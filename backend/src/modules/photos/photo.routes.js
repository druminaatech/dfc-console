import { Router } from 'express';
import { authenticateUser } from '../../middlewares/auth.js';
import { upload } from '../../middlewares/upload.js';
import ApiResponse from '../../utils/apiResponse.js';
import AppError from '../../utils/appError.js';
import asyncHandler from '../../utils/asyncHandler.js';
import { PERMISSIONS as P } from '../../config/permissions.js';
import { uploadFile, deleteFile, getPresignedUrl } from '../../services/storage.service.js';

const router = Router();
router.use(authenticateUser);

// Photos are changed from the customer, employee and loan screens, so any of these rights is enough.
// A read-only role (viewer) must not be able to upload or delete.
const CAN_CHANGE = [P.CUSTOMER_CREATE, P.CUSTOMER_UPDATE, P.EMPLOYEE_CREATE, P.EMPLOYEE_UPDATE, P.LOAN_CREATE];
const canChangePhotos = (req, _res, next) =>
  req.user.role === 'SUPER_ADMIN' || CAN_CHANGE.some((p) => req.user.permissions.includes(p))
    ? next()
    : next(new AppError('Permission denied', 403));

router.post('/upload', canChangePhotos, upload.single('photo'), asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ success: false, message: 'No photo file provided' });
  const { key } = await uploadFile(req.file.buffer, req.file.originalname, req.file.mimetype, 'photos');
  // Bucket is private (SSE, presigned reads elsewhere), so the preview needs a signed URL
  ApiResponse.success(res, { url: await getPresignedUrl(key), key }, 'Photo uploaded', 201);
}));

// Fresh signed URL for a stored photo key (upload-time URLs expire and keys alone cannot be rendered)
router.get('/url', asyncHandler(async (req, res) => {
  const key = String(req.query.key || '');
  if (!/^(photos|employees\/photos)\//.test(key) || key.includes('..')) {
    return res.status(400).json({ success: false, message: 'Invalid photo key' });
  }
  ApiResponse.success(res, { url: await getPresignedUrl(key) });
}));

router.delete('/*key', canChangePhotos, asyncHandler(async (req, res) => {
  const key = req.params.key.join('/'); // Express 5 wildcard params are an array of path segments
  // Only photo objects: this route must not be able to delete documents/receipts
  if (!/^(photos|employees\/photos)\//.test(key) || key.includes('..')) {
    return res.status(400).json({ success: false, message: 'Invalid photo key' });
  }
  await deleteFile(key);
  ApiResponse.success(res, null, 'Photo deleted');
}));

export default router;
