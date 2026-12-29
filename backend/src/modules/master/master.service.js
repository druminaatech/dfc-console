import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';

// ── State ─────────────────────────────────────────────────────────────────────
export const stateService = {
  async getAll({ search, isActive } = {}) {
    const where = {};
    if (isActive !== undefined) where.isActive = isActive === 'true';
    if (search) where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { code: { contains: search, mode: 'insensitive' } },
    ];
    return prisma.state.findMany({
      where,
      orderBy: { name: 'asc' },
      include: { _count: { select: { cities: true } } },
    });
  },
  async getById(id) {
    const r = await prisma.state.findUnique({ where: { id }, include: { cities: { orderBy: { name: 'asc' } } } });
    if (!r) throw new AppError('State not found', 404);
    return r;
  },
  async create(data) {
    return prisma.state.create({ data: { name: data.name.trim(), code: data.code.trim().toUpperCase() } });
  },
  async update(id, data) {
    await stateService.getById(id);
    return prisma.state.update({ where: { id }, data: { name: data.name?.trim(), code: data.code?.trim().toUpperCase() } });
  },
  async toggleActive(id) {
    const r = await stateService.getById(id);
    return prisma.state.update({ where: { id }, data: { isActive: !r.isActive } });
  },
  async remove(id) {
    await stateService.getById(id);
    return prisma.state.delete({ where: { id } });
  },
};

// ── City ──────────────────────────────────────────────────────────────────────
export const cityService = {
  async getAll({ search, isActive, stateId } = {}) {
    const where = {};
    if (isActive !== undefined) where.isActive = isActive === 'true';
    if (stateId) where.stateId = stateId;
    if (search) where.name = { contains: search, mode: 'insensitive' };
    return prisma.city.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        state: { select: { id: true, name: true, code: true } },
        _count: { select: { areas: true } },
      },
    });
  },
  async getById(id) {
    const r = await prisma.city.findUnique({ where: { id }, include: { state: true, areas: { orderBy: { name: 'asc' } } } });
    if (!r) throw new AppError('City not found', 404);
    return r;
  },
  async create(data) {
    const state = await prisma.state.findUnique({ where: { id: data.stateId } });
    if (!state) throw new AppError('State not found', 404);
    return prisma.city.create({ data: { name: data.name.trim(), stateId: data.stateId } });
  },
  async update(id, data) {
    await cityService.getById(id);
    return prisma.city.update({ where: { id }, data: { name: data.name?.trim(), stateId: data.stateId } });
  },
  async toggleActive(id) {
    const r = await cityService.getById(id);
    return prisma.city.update({ where: { id }, data: { isActive: !r.isActive } });
  },
  async remove(id) {
    await cityService.getById(id);
    return prisma.city.delete({ where: { id } });
  },
};

// ── Area ──────────────────────────────────────────────────────────────────────
export const areaService = {
  async getAll({ search, isActive, cityId } = {}) {
    const where = {};
    if (isActive !== undefined) where.isActive = isActive === 'true';
    if (cityId) where.cityId = cityId;
    if (search) where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { pincode: { contains: search } },
    ];
    return prisma.area.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        city: { select: { id: true, name: true, state: { select: { id: true, name: true, code: true } } } },
      },
    });
  },
  async getById(id) {
    const r = await prisma.area.findUnique({ where: { id }, include: { city: { include: { state: true } } } });
    if (!r) throw new AppError('Area not found', 404);
    return r;
  },
  async create(data) {
    const city = await prisma.city.findUnique({ where: { id: data.cityId } });
    if (!city) throw new AppError('City not found', 404);
    return prisma.area.create({ data: { name: data.name.trim(), cityId: data.cityId, pincode: data.pincode || null } });
  },
  async update(id, data) {
    await areaService.getById(id);
    return prisma.area.update({ where: { id }, data: { name: data.name?.trim(), cityId: data.cityId, pincode: data.pincode || null } });
  },
  async toggleActive(id) {
    const r = await areaService.getById(id);
    return prisma.area.update({ where: { id }, data: { isActive: !r.isActive } });
  },
  async remove(id) {
    await areaService.getById(id);
    return prisma.area.delete({ where: { id } });
  },
};

// ── Branch ────────────────────────────────────────────────────────────────────
export const branchService = {
  async getAll({ search, isActive } = {}) {
    const where = {};
    if (isActive !== undefined) where.isActive = isActive === 'true';
    if (search) where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { code: { contains: search, mode: 'insensitive' } },
      { address: { contains: search, mode: 'insensitive' } },
    ];
    return prisma.branch.findMany({ where, orderBy: { name: 'asc' } });
  },
  async getById(id) {
    const r = await prisma.branch.findUnique({ where: { id } });
    if (!r) throw new AppError('Branch not found', 404);
    return r;
  },
  async create(data) {
    return prisma.branch.create({
      data: {
        name: data.name.trim(),
        code: data.code.trim().toUpperCase(),
        address: data.address || null,
        phone: data.phone || null,
        email: data.email || null,
      },
    });
  },
  async update(id, data) {
    await branchService.getById(id);
    return prisma.branch.update({
      where: { id },
      data: {
        name: data.name?.trim(),
        code: data.code?.trim().toUpperCase(),
        address: data.address ?? undefined,
        phone: data.phone ?? undefined,
        email: data.email ?? undefined,
      },
    });
  },
  async toggleActive(id) {
    const r = await branchService.getById(id);
    return prisma.branch.update({ where: { id }, data: { isActive: !r.isActive } });
  },
  async remove(id) {
    await branchService.getById(id);
    return prisma.branch.delete({ where: { id } });
  },
};

// ── Loan Type ─────────────────────────────────────────────────────────────────
export const loanTypeService = {
  async getAll({ search, isActive } = {}) {
    const where = {};
    if (isActive !== undefined) where.isActive = isActive === 'true';
    if (search) where.name = { contains: search, mode: 'insensitive' };
    return prisma.loanType.findMany({ where, orderBy: { name: 'asc' } });
  },
  async getById(id) {
    const r = await prisma.loanType.findUnique({ where: { id } });
    if (!r) throw new AppError('Loan type not found', 404);
    return r;
  },
  async create(data) {
    return prisma.loanType.create({
      data: {
        name: data.name.trim(),
        description: data.description || null,
        minAmount: Number(data.minAmount) || 1000,
        maxAmount: Number(data.maxAmount) || 10000000,
        minInterestRate: Number(data.minInterestRate) || 1,
        maxInterestRate: Number(data.maxInterestRate) || 36,
        minTenure: Number(data.minTenure) || 1,
        maxTenure: Number(data.maxTenure) || 360,
      },
    });
  },
  async update(id, data) {
    await loanTypeService.getById(id);
    return prisma.loanType.update({
      where: { id },
      data: {
        name: data.name?.trim(),
        description: data.description ?? undefined,
        minAmount: data.minAmount !== undefined ? Number(data.minAmount) : undefined,
        maxAmount: data.maxAmount !== undefined ? Number(data.maxAmount) : undefined,
        minInterestRate: data.minInterestRate !== undefined ? Number(data.minInterestRate) : undefined,
        maxInterestRate: data.maxInterestRate !== undefined ? Number(data.maxInterestRate) : undefined,
        minTenure: data.minTenure !== undefined ? Number(data.minTenure) : undefined,
        maxTenure: data.maxTenure !== undefined ? Number(data.maxTenure) : undefined,
      },
    });
  },
  async toggleActive(id) {
    const r = await loanTypeService.getById(id);
    return prisma.loanType.update({ where: { id }, data: { isActive: !r.isActive } });
  },
  async remove(id) {
    await loanTypeService.getById(id);
    return prisma.loanType.delete({ where: { id } });
  },
};

// ── Bank ──────────────────────────────────────────────────────────────────────
export const bankService = {
  async getAll({ search, isActive } = {}) {
    const where = {};
    if (isActive !== undefined) where.isActive = isActive === 'true';
    if (search) where.OR = [
      { name: { contains: search, mode: 'insensitive' } },
      { ifscPrefix: { contains: search, mode: 'insensitive' } },
    ];
    return prisma.bank.findMany({ where, orderBy: { name: 'asc' } });
  },
  async getById(id) {
    const r = await prisma.bank.findUnique({ where: { id } });
    if (!r) throw new AppError('Bank not found', 404);
    return r;
  },
  async create(data) {
    return prisma.bank.create({
      data: { name: data.name.trim(), ifscPrefix: data.ifscPrefix?.trim().toUpperCase() || null },
    });
  },
  async update(id, data) {
    await bankService.getById(id);
    return prisma.bank.update({
      where: { id },
      data: { name: data.name?.trim(), ifscPrefix: data.ifscPrefix?.trim().toUpperCase() ?? undefined },
    });
  },
  async toggleActive(id) {
    const r = await bankService.getById(id);
    return prisma.bank.update({ where: { id }, data: { isActive: !r.isActive } });
  },
  async remove(id) {
    await bankService.getById(id);
    return prisma.bank.delete({ where: { id } });
  },
};
