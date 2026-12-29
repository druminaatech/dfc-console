import { Router } from 'express';
import { authenticateUser, requirePermission } from '../../middlewares/auth.js';
import * as ctrl from './master.controller.js';
import { PERMISSIONS } from '../../config/permissions.js';

const router = Router();
router.use(authenticateUser);

const readPerm  = requirePermission(PERMISSIONS.MASTER_VIEW);
const writePerm = requirePermission(PERMISSIONS.MASTER_UPDATE);

const resource = (r, c) => {
  r.get('/',          readPerm,  c.getAll);
  r.get('/:id',       readPerm,  c.getById);
  r.post('/',         writePerm, c.create);
  r.put('/:id',       writePerm, c.update);
  r.patch('/:id/toggle', writePerm, c.toggleActive);
  r.delete('/:id',    writePerm, c.remove);
};

const stateRouter    = Router(); resource(stateRouter,    ctrl.stateCtrl);    router.use('/states',     stateRouter);
const cityRouter     = Router(); resource(cityRouter,     ctrl.cityCtrl);     router.use('/cities',     cityRouter);
const areaRouter     = Router(); resource(areaRouter,     ctrl.areaCtrl);     router.use('/areas',      areaRouter);
const branchRouter   = Router(); resource(branchRouter,   ctrl.branchCtrl);   router.use('/branches',   branchRouter);
const loanTypeRouter = Router(); resource(loanTypeRouter, ctrl.loanTypeCtrl); router.use('/loan-types', loanTypeRouter);
const bankRouter     = Router(); resource(bankRouter,     ctrl.bankCtrl);     router.use('/banks',      bankRouter);

export default router;
