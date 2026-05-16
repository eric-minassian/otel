export interface EnvironmentConfig {
  env: { account: string; region: string };
  stageName: 'Dev' | 'Staging' | 'Prod';
  dbInstanceType: 'small' | 'medium';
  apiDesiredCount: number;
  gatewayDesiredCount: number;
  domainName?: string;
}
