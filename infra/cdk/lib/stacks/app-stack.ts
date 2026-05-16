import * as path from 'node:path';
import * as cdk from 'aws-cdk-lib';
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront';
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins';
import * as cw from 'aws-cdk-lib/aws-cloudwatch';
import type * as cognito from 'aws-cdk-lib/aws-cognito';
import type * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import type * as rds from 'aws-cdk-lib/aws-rds';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment';
import type * as secrets from 'aws-cdk-lib/aws-secretsmanager';
import type { Construct } from 'constructs';
import type { EnvironmentConfig } from '../../config/types';
import { FargateWithCollector } from '../constructs/fargate-with-collector';

export interface AppStackProps extends cdk.StackProps {
  config: EnvironmentConfig;
  vpc: ec2.IVpc;
  database: rds.IDatabaseInstance;
  dbSecret: secrets.ISecret;
  userPool: cognito.IUserPool;
  userPoolClient: cognito.IUserPoolClient;
}

export class AppStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: AppStackProps) {
    super(scope, id, props);

    // --- API service (Fargate + sidecar) ---
    const apiImage = ecs.ContainerImage.fromAsset(path.join(__dirname, '../../../..'), {
      file: 'apps/api/Dockerfile',
    });

    const api = new FargateWithCollector(this, 'Api', {
      vpc: props.vpc,
      serviceName: 'api',
      appImage: apiImage,
      appPort: 3001,
      desiredCount: props.config.apiDesiredCount,
      cpu: 512,
      memoryMiB: 1024,
      publicLoadBalancer: true,
      collectorConfigSsmName: `/otel-ref/${props.config.stageName}/collector/sidecar`,
      appEnvironment: {
        NODE_ENV: 'production',
        DEPLOYMENT_ENV: props.config.stageName,
        CORS_ORIGIN: '*',
      },
      appSecrets: {
        DATABASE_URL: ecs.Secret.fromSecretsManager(props.dbSecret, 'host'),
        JWT_SECRET: ecs.Secret.fromSecretsManager(props.dbSecret, 'password'),
      },
    });
    props.database.connections.allowDefaultPortFrom(api.service.service);

    // --- Browser-facing gateway collector (CloudFront → Fargate ALB) ---
    const gateway = new FargateWithCollector(this, 'GatewayCollector', {
      vpc: props.vpc,
      serviceName: 'web-gateway-collector',
      appImage: ecs.ContainerImage.fromRegistry(
        'public.ecr.aws/aws-observability/aws-otel-collector:latest',
      ),
      appPort: 4318,
      desiredCount: props.config.gatewayDesiredCount,
      cpu: 256,
      memoryMiB: 512,
      publicLoadBalancer: true,
      collectorConfigSsmName: `/otel-ref/${props.config.stageName}/collector/gateway`,
    });

    // --- Web SPA: S3 + CloudFront ---
    const webBucket = new s3.Bucket(this, 'WebBucket', {
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    const distribution = new cloudfront.Distribution(this, 'WebDistribution', {
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(webBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
      },
      additionalBehaviors: {
        '/api/*': {
          origin: new origins.LoadBalancerV2Origin(api.service.loadBalancer, {
            protocolPolicy: cloudfront.OriginProtocolPolicy.HTTP_ONLY,
          }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
        '/v1/*': {
          origin: new origins.LoadBalancerV2Origin(gateway.service.loadBalancer, {
            protocolPolicy: cloudfront.OriginProtocolPolicy.HTTP_ONLY,
          }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
        },
      },
      defaultRootObject: 'index.html',
      errorResponses: [
        { httpStatus: 403, responseHttpStatus: 200, responsePagePath: '/index.html' },
        { httpStatus: 404, responseHttpStatus: 200, responsePagePath: '/index.html' },
      ],
    });

    new s3deploy.BucketDeployment(this, 'WebDeploy', {
      sources: [s3deploy.Source.asset(path.join(__dirname, '../../../../apps/web/dist'))],
      destinationBucket: webBucket,
      distribution,
      distributionPaths: ['/*'],
    });

    // --- Observability dashboard ---
    const dashboard = new cw.Dashboard(this, 'Dashboard', {
      dashboardName: `otel-ref-${props.config.stageName}`,
    });
    dashboard.addWidgets(
      new cw.GraphWidget({
        title: 'API request rate',
        left: [
          new cw.Metric({
            namespace: 'OtelRef',
            metricName: 'http.server.request.duration',
            dimensionsMap: { 'service.name': 'api' },
            statistic: 'SampleCount',
            period: cdk.Duration.minutes(1),
          }),
        ],
      }),
      new cw.GraphWidget({
        title: 'p99 latency (ms)',
        left: [
          new cw.Metric({
            namespace: 'OtelRef',
            metricName: 'http.server.request.duration',
            dimensionsMap: { 'service.name': 'api' },
            statistic: 'p99',
            period: cdk.Duration.minutes(1),
          }),
        ],
      }),
      new cw.GraphWidget({
        title: 'Web vitals — LCP p75',
        left: [
          new cw.Metric({
            namespace: 'OtelRef/Web',
            metricName: 'web_vitals.lcp',
            statistic: 'p75',
            period: cdk.Duration.minutes(5),
          }),
        ],
      }),
    );

    new cw.Alarm(this, 'Api5xxAlarm', {
      metric: api.service.loadBalancer.metrics.httpCodeTarget(
        cdk.aws_elasticloadbalancingv2.HttpCodeTarget.TARGET_5XX_COUNT,
        { period: cdk.Duration.minutes(1), statistic: 'Sum' },
      ),
      threshold: 5,
      evaluationPeriods: 3,
      comparisonOperator: cw.ComparisonOperator.GREATER_THAN_THRESHOLD,
    });

    new cdk.CfnOutput(this, 'WebUrl', { value: `https://${distribution.distributionDomainName}` });
    new cdk.CfnOutput(this, 'ApiAlbDns', { value: api.service.loadBalancer.loadBalancerDnsName });
    new cdk.CfnOutput(this, 'CollectorAlbDns', {
      value: gateway.service.loadBalancer.loadBalancerDnsName,
    });
  }
}
