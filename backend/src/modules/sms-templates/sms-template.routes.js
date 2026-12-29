import { Router } from 'express';
import { z } from 'zod';
import smsTemplateService from './sms-template.service.js';
import asyncHandler from '../../utils/asyncHandler.js';
import ApiResponse from '../../utils/apiResponse.js';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { PERMISSIONS } from '../../config/permissions.js';

const router = Router();
router.use(authenticateUser);

const createSchema = z.object({
  name:        z.string().min(1).max(100),
  messageType: z.enum(['TRANSACTIONAL', 'PROMOTIONAL']).optional(),
  encoding:    z.enum(['GSM', 'UNICODE']).optional(),
  content:     z.string().min(1).max(1000),
});

const updateSchema = createSchema.partial().extend({
  isActive: z.boolean().optional(),
});

/**
 * @swagger
 * tags:
 *   name: SMS Templates
 *   description: Manage reusable SMS message templates
 */

/**
 * @swagger
 * components:
 *   schemas:
 *     SmsTemplate:
 *       type: object
 *       properties:
 *         id:
 *           type: string
 *           format: uuid
 *           example: "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
 *         name:
 *           type: string
 *           example: "LOAN_APPROVED"
 *         messageType:
 *           type: string
 *           enum: [TRANSACTIONAL, PROMOTIONAL]
 *           example: "TRANSACTIONAL"
 *         encoding:
 *           type: string
 *           enum: [GSM, UNICODE]
 *           example: "GSM"
 *         content:
 *           type: string
 *           example: "Dear {name}, your loan {loanNo} of Rs.{amount} has been approved. - Dada Finance"
 *         variables:
 *           type: array
 *           items:
 *             type: string
 *           example: ["name", "loanNo", "amount"]
 *         charCount:
 *           type: integer
 *           example: 78
 *         creditCost:
 *           type: integer
 *           example: 1
 *         isActive:
 *           type: boolean
 *           example: true
 *         createdAt:
 *           type: string
 *           format: date-time
 *         updatedAt:
 *           type: string
 *           format: date-time
 *     SmsTemplateCreate:
 *       type: object
 *       required:
 *         - name
 *         - content
 *       properties:
 *         name:
 *           type: string
 *           maxLength: 100
 *           example: "LOAN_APPROVED"
 *         messageType:
 *           type: string
 *           enum: [TRANSACTIONAL, PROMOTIONAL]
 *           default: TRANSACTIONAL
 *         encoding:
 *           type: string
 *           enum: [GSM, UNICODE]
 *           default: GSM
 *         content:
 *           type: string
 *           maxLength: 1000
 *           example: "Dear {name}, your loan {loanNo} of Rs.{amount} has been approved. - Dada Finance"
 *     SmsTemplateUpdate:
 *       type: object
 *       properties:
 *         name:
 *           type: string
 *           maxLength: 100
 *         messageType:
 *           type: string
 *           enum: [TRANSACTIONAL, PROMOTIONAL]
 *         encoding:
 *           type: string
 *           enum: [GSM, UNICODE]
 *         content:
 *           type: string
 *           maxLength: 1000
 *         isActive:
 *           type: boolean
 */

/**
 * @swagger
 * /sms-templates:
 *   get:
 *     summary: Get all SMS templates
 *     tags: [SMS Templates]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: isActive
 *         schema:
 *           type: string
 *           enum: [true, false]
 *         description: Filter by active status
 *       - in: query
 *         name: messageType
 *         schema:
 *           type: string
 *           enum: [TRANSACTIONAL, PROMOTIONAL]
 *         description: Filter by message type
 *       - in: query
 *         name: search
 *         schema:
 *           type: string
 *         description: Search by template name
 *     responses:
 *       200:
 *         description: List of SMS templates
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       type: array
 *                       items:
 *                         $ref: '#/components/schemas/SmsTemplate'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden — insufficient permissions
 */
router.get('/', requirePermission(PERMISSIONS.SETTINGS_VIEW), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await smsTemplateService.getAll(req.query), 'SMS templates fetched');
}));

/**
 * @swagger
 * /sms-templates/{id}:
 *   get:
 *     summary: Get a single SMS template by ID
 *     tags: [SMS Templates]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: SMS template ID
 *     responses:
 *       200:
 *         description: SMS template details
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/SmsTemplate'
 *       404:
 *         description: Template not found
 *       401:
 *         description: Unauthorized
 */
router.get('/:id', requirePermission(PERMISSIONS.SETTINGS_VIEW), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await smsTemplateService.getById(req.params.id), 'SMS template fetched');
}));

/**
 * @swagger
 * /sms-templates:
 *   post:
 *     summary: Create a new SMS template
 *     tags: [SMS Templates]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/SmsTemplateCreate'
 *           example:
 *             name: "LOAN_APPROVED"
 *             messageType: "TRANSACTIONAL"
 *             encoding: "GSM"
 *             content: "Dear {name}, your loan {loanNo} of Rs.{amount} has been approved. Please visit your branch to proceed with disbursement. - Dada Finance"
 *     responses:
 *       201:
 *         description: Template created successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/SmsTemplate'
 *       400:
 *         description: Validation error
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden — insufficient permissions
 */
router.post('/', requirePermission(PERMISSIONS.SETTINGS_UPDATE), validate(createSchema), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await smsTemplateService.create(req.body, req.user.id), 'SMS template created', 201);
}));

/**
 * @swagger
 * /sms-templates/{id}:
 *   put:
 *     summary: Update an existing SMS template
 *     tags: [SMS Templates]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: SMS template ID
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/SmsTemplateUpdate'
 *           example:
 *             content: "Dear {name}, your loan {loanNo} of Rs.{amount} has been approved. - Dada Finance"
 *             isActive: true
 *     responses:
 *       200:
 *         description: Template updated successfully
 *         content:
 *           application/json:
 *             schema:
 *               allOf:
 *                 - $ref: '#/components/schemas/SuccessResponse'
 *                 - type: object
 *                   properties:
 *                     data:
 *                       $ref: '#/components/schemas/SmsTemplate'
 *       400:
 *         description: Validation error
 *       404:
 *         description: Template not found
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden — insufficient permissions
 */
router.put('/:id', requirePermission(PERMISSIONS.SETTINGS_UPDATE), validate(updateSchema), asyncHandler(async (req, res) => {
  ApiResponse.success(res, await smsTemplateService.update(req.params.id, req.body, req.user.id), 'SMS template updated');
}));

/**
 * @swagger
 * /sms-templates/{id}:
 *   delete:
 *     summary: Delete an SMS template
 *     tags: [SMS Templates]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *           format: uuid
 *         description: SMS template ID
 *     responses:
 *       200:
 *         description: Template deleted successfully
 *       404:
 *         description: Template not found
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden — insufficient permissions
 */
router.delete('/:id', requirePermission(PERMISSIONS.SETTINGS_UPDATE), asyncHandler(async (req, res) => {
  await smsTemplateService.delete(req.params.id);
  ApiResponse.success(res, null, 'SMS template deleted');
}));

export default router;
