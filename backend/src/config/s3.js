import { S3Client } from '@aws-sdk/client-s3';
import config from './env.js';

const s3 = new S3Client({
  region: config.s3.region,
  ...(config.s3.endpoint && { endpoint: config.s3.endpoint }),
  credentials: {
    accessKeyId: config.s3.accessKey,
    secretAccessKey: config.s3.secretKey,
  },
});

export default s3;
