import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';

// Extract {variable} placeholders from content
function extractVars(content) {
  const matches = content.match(/\{(\w+)\}/g) || [];
  return [...new Set(matches.map((m) => m.slice(1, -1)))];
}

// GSM-7 charset for character counting
const GSM_CHARS = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1bÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?' +
  '¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà'
);

function calcCost(content, encoding) {
  if (encoding === 'UNICODE') {
    const len = content.length;
    return len <= 70 ? 1 : Math.ceil(len / 67);
  }
  const len = [...content].reduce((acc, c) => acc + (GSM_CHARS.has(c) ? 1 : 2), 0);
  return len <= 160 ? 1 : Math.ceil(len / 153);
}

class SmsTemplateService {
  async getAll(query = {}) {
    const where = {};
    if (query.isActive !== undefined) where.isActive = query.isActive === 'true';
    if (query.messageType) where.messageType = query.messageType;
    if (query.search) where.name = { contains: query.search, mode: 'insensitive' };
    return prisma.smsTemplate.findMany({ where, orderBy: { createdAt: 'desc' } });
  }

  async getById(id) {
    const tpl = await prisma.smsTemplate.findUnique({ where: { id } });
    if (!tpl) throw new AppError('SMS template not found', 404);
    return tpl;
  }

  async create(data, userId) {
    const variables = extractVars(data.content);
    const creditCost = calcCost(data.content, data.encoding || 'GSM');
    return prisma.smsTemplate.create({
      data: {
        name:        data.name,
        messageType: data.messageType || 'TRANSACTIONAL',
        encoding:    data.encoding    || 'GSM',
        content:     data.content,
        variables,
        charCount:   data.content.length,
        creditCost,
        createdBy:   userId,
      },
    });
  }

  async update(id, data, userId) {
    await this.getById(id);
    const patch = { updatedBy: userId };
    if (data.name)        patch.name        = data.name;
    if (data.messageType) patch.messageType = data.messageType;
    if (data.encoding)    patch.encoding    = data.encoding;
    if (data.content !== undefined) {
      patch.content    = data.content;
      patch.variables  = extractVars(data.content);
      patch.charCount  = data.content.length;
      patch.creditCost = calcCost(data.content, data.encoding || 'GSM');
    }
    if (data.isActive !== undefined) patch.isActive = data.isActive;
    return prisma.smsTemplate.update({ where: { id }, data: patch });
  }

  async delete(id) {
    await this.getById(id);
    return prisma.smsTemplate.delete({ where: { id } });
  }
}

export default new SmsTemplateService();
