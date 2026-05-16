import * as cdk from 'aws-cdk-lib';
import type * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as ecs from 'aws-cdk-lib/aws-ecs';
import * as ecsp from 'aws-cdk-lib/aws-ecs-patterns';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as logs from 'aws-cdk-lib/aws-logs';
import { Construct } from 'constructs';

export interface FargateWithCollectorProps {
  vpc: ec2.IVpc;
  serviceName: string;
  appImage: ecs.ContainerImage;
  appPort: number;
  appEnvironment?: Record<string, string>;
  appSecrets?: Record<string, ecs.Secret>;
  collectorConfigSsmName: string;
  desiredCount?: number;
  cpu?: number;
  memoryMiB?: number;
  publicLoadBalancer?: boolean;
}

/**
 * Fargate service with an aws-otel-collector sidecar.
 * The app sends OTLP to localhost:4318 (sidecar); sidecar exports to X-Ray / CloudWatch.
 */
export class FargateWithCollector extends Construct {
  readonly service: ecsp.ApplicationLoadBalancedFargateService;

  constructor(scope: Construct, id: string, props: FargateWithCollectorProps) {
    super(scope, id);

    const cluster = new ecs.Cluster(this, 'Cluster', {
      vpc: props.vpc,
      containerInsightsV2: ecs.ContainerInsights.ENABLED,
    });

    const taskRole = new iam.Role(this, 'TaskRole', {
      assumedBy: new iam.ServicePrincipal('ecs-tasks.amazonaws.com'),
      managedPolicies: [
        iam.ManagedPolicy.fromAwsManagedPolicyName('AWSXRayDaemonWriteAccess'),
        iam.ManagedPolicy.fromAwsManagedPolicyName('CloudWatchAgentServerPolicy'),
      ],
    });
    taskRole.addToPolicy(
      new iam.PolicyStatement({
        actions: [
          'ssm:GetParameters',
          'ssm:GetParameter',
          'logs:PutLogEvents',
          'logs:CreateLogStream',
          'logs:CreateLogGroup',
          'logs:DescribeLogStreams',
          'logs:DescribeLogGroups',
          'xray:PutTraceSegments',
          'xray:PutTelemetryRecords',
          'xray:GetSamplingRules',
          'xray:GetSamplingTargets',
          'cloudwatch:PutMetricData',
        ],
        resources: ['*'],
      }),
    );

    this.service = new ecsp.ApplicationLoadBalancedFargateService(this, 'Service', {
      cluster,
      cpu: props.cpu ?? 512,
      memoryLimitMiB: props.memoryMiB ?? 1024,
      desiredCount: props.desiredCount ?? 1,
      publicLoadBalancer: props.publicLoadBalancer ?? false,
      taskImageOptions: {
        image: props.appImage,
        containerName: 'app',
        containerPort: props.appPort,
        taskRole,
        environment: {
          OTEL_EXPORTER_OTLP_ENDPOINT: 'http://localhost:4318',
          OTEL_SERVICE_NAME: props.serviceName,
          ...(props.appEnvironment ?? {}),
        },
        secrets: props.appSecrets,
        logDriver: ecs.LogDrivers.awsLogs({
          streamPrefix: 'app',
          logRetention: logs.RetentionDays.ONE_MONTH,
        }),
      },
      circuitBreaker: { rollback: true },
    });

    this.service.targetGroup.configureHealthCheck({ path: '/health', healthyHttpCodes: '200' });

    const taskDef = this.service.taskDefinition;
    taskDef.addContainer('collector', {
      image: ecs.ContainerImage.fromRegistry(
        'public.ecr.aws/aws-observability/aws-otel-collector:latest',
      ),
      essential: true,
      cpu: 128,
      memoryLimitMiB: 256,
      environment: {
        AWS_REGION: cdk.Stack.of(this).region,
        SERVICE_NAME: props.serviceName,
      },
      command: ['--config=env:OTEL_CONFIG_CONTENT'],
      secrets: {
        OTEL_CONFIG_CONTENT: ecs.Secret.fromSsmParameter(
          // Imported via SSM parameter (uploaded by ops) containing the YAML contents.
          cdk.aws_ssm.StringParameter.fromStringParameterName(
            this,
            'CollectorConfig',
            props.collectorConfigSsmName,
          ),
        ),
      },
      portMappings: [
        { containerPort: 4317, protocol: ecs.Protocol.TCP },
        { containerPort: 4318, protocol: ecs.Protocol.TCP },
      ],
      logging: ecs.LogDrivers.awsLogs({
        streamPrefix: 'otel-collector',
        logRetention: logs.RetentionDays.TWO_WEEKS,
      }),
      healthCheck: {
        command: ['CMD-SHELL', 'wget -qO- http://localhost:13133/ || exit 1'],
        interval: cdk.Duration.seconds(30),
        retries: 3,
      },
    });
  }
}
