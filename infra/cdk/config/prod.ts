import type { EnvironmentConfig } from './types';

export const prodConfig: EnvironmentConfig = {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT ?? '',
    region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
  },
  stageName: 'Prod',
  dbInstanceType: 'medium',
  apiDesiredCount: 2,
  gatewayDesiredCount: 2,
};
