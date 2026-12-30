import { S3Client } from '@aws-sdk/client-s3';
import config from './env.js';

const s3 = new S3Client({
  region: config.s3.region,
  // The global endpoint breaks non-us-east-1 buckets (PermanentRedirect); the SDK picks the regional one itself
  ...(config.s3.endpoint && config.s3.endpoint !== 'https://s3.amazonaws.com' && { endpoint: config.s3.endpoint }),
  credentials: {
    accessKeyId: config.s3.accessKey,
    secretAccessKey: config.s3.secretKey,
  },
});

export default s3;
