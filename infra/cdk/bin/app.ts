import * as cdk from 'aws-cdk-lib';
import { Aspects, Tags } from 'aws-cdk-lib';
import { AwsSolutionsChecks } from 'cdk-nag';
import { devConfig } from '../config/dev';
import { prodConfig } from '../config/prod';
import type { EnvironmentConfig } from '../config/types';
import { AppStack } from '../lib/stacks/app-stack';
import { FoundationStack } from '../lib/stacks/foundation-stack';

const app = new cdk.App();
const stage = (app.node.tryGetContext('stage') ?? 'dev') as 'dev' | 'prod';
const config: EnvironmentConfig = stage === 'prod' ? prodConfig : devConfig;

const prefix = `OtelRef-${config.stageName}`;

const foundation = new FoundationStack(app, `${prefix}-Foundation`, {
  env: config.env,
  config,
});

new AppStack(app, `${prefix}-App`, {
  env: config.env,
  config,
  vpc: foundation.vpc,
  database: foundation.database,
  dbSecret: foundation.dbSecret,
  userPool: foundation.userPool,
  userPoolClient: foundation.userPoolClient,
});

Tags.of(app).add('otel-ref:stage', config.stageName);
Tags.of(app).add('otel-ref:managed-by', 'cdk');

Aspects.of(app).add(new AwsSolutionsChecks({ verbose: true }));
