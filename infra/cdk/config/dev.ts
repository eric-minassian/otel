import type { EnvironmentConfig } from './types';

export const devConfig: EnvironmentConfig = {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT ?? '',
    region: process.env.CDK_DEFAULT_REGION ?? 'us-east-1',
  },
  stageName: 'Dev',
  dbInstanceType: 'small',
  apiDesiredCount: 1,
  gatewayDesiredCount: 1,
};
