import prisma from '../../config/database.js';
import AppError from '../../utils/appError.js';
import { paginate, paginationMeta } from '../../utils/pagination.js';
import { branchOf } from '../../utils/branchScope.js';
import { canActOn } from '../../config/permissions.js';

const userSelect = {
  id: true, name: true, email: true, phone: true, role: true,
  branchId: true, employeeCode: true, isActive: true, lastLoginAt: true, createdAt: true,
};

class UserService {
  async list(query, currentUser) {
    const { skip, take, page, limit } = paginate(query);
    const where = { deletedAt: null };
    if (query.role) where.role = query.role;
    // Branch-scoped: non-admins only see their branch
    if (!['SUPER_ADMIN', 'ADMIN'].includes(currentUser.role) && currentUser.branchId) {
      where.branchId = currentUser.branchId;
    } else if (query.branchId) {
      where.branchId = query.branchId;
    }
    const [users, total] = await Promise.all([
      prisma.user.findMany({ where, skip, take, select: userSelect, orderBy: { createdAt: 'desc' } }),
      prisma.user.count({ where }),
    ]);
    return { users, pagination: paginationMeta(total, page, limit) };
  }

  async getMe(userId) {
    return prisma.user.findUnique({ where: { id: userId }, select: userSelect });
  }

  async getById(id, currentUser) {
    const branchId = branchOf(currentUser);
    const user = await prisma.user.findFirst({ where: { id, deletedAt: null, ...(branchId && { branchId }) }, select: userSelect });
    if (!user) throw new AppError('User not found', 404);
    return user;
  }

  async toggleActive(id, currentUser) {
    const user = await prisma.user.findFirst({ where: { id, deletedAt: null } });
    if (!user) throw new AppError('User not found', 404);
    if (user.id === currentUser.id) throw new AppError('Cannot deactivate your own account', 400);
    if (!canActOn(currentUser.role, user.role)) throw new AppError('Only a super admin can change a super admin account', 403);
    // Prevent deactivating last SUPER_ADMIN
    if (user.role === 'SUPER_ADMIN') {
      const count = await prisma.user.count({ where: { role: 'SUPER_ADMIN', isActive: true, deletedAt: null } });
      if (count <= 1 && user.isActive) throw new AppError('Cannot deactivate the last active SUPER_ADMIN', 400);
    }
    return prisma.user.update({ where: { id }, data: { isActive: !user.isActive }, select: userSelect });
  }
}

export default new UserService();
