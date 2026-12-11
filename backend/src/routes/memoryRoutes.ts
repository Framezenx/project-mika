import { Router } from 'express';
import { MEMORY_CATEGORIES, type MemoryCategory } from '../../../shared/src/contracts.js';
import type { AuthenticatedRequest } from '../security/authMiddleware.js';
import type { MemoryService } from '../services/memoryService.js';

export function createMemoryRoutes(memoryService: MemoryService): Router {
  const router = Router();

  router.get('/', (req: AuthenticatedRequest, res) => {
    const rawCat = typeof req.query.category === 'string' ? req.query.category : undefined;
    const category =
      rawCat && MEMORY_CATEGORIES.includes(rawCat as MemoryCategory)
        ? (rawCat as MemoryCategory)
        : undefined;
    const includePending = req.query.includePending !== 'false';
    const items = memoryService.listMemories(req.authUser!.id, { category, includePending });
    res.json({ memories: items });
  });

  router.post('/', (req: AuthenticatedRequest, res, next) => {
    try {
      const item = memoryService.createMemory(req.authUser!.id, {
        category: req.body?.category,
        content: req.body?.content,
        sourceSessionId: typeof req.body?.sourceSessionId === 'string' ? req.body.sourceSessionId : null,
        consentGiven: req.body?.consentGiven === true
      });
      res.status(201).json({ memory: item });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:id', (req: AuthenticatedRequest, res, next) => {
    try {
      const updated = memoryService.updateMemory(req.authUser!.id, String(req.params.id), {
        content: req.body?.content,
        category: req.body?.category,
        approveConsent: req.body?.approveConsent === true
      });
      if (!updated) {
        res.status(404).json({ error: { code: 'MEMORY_NOT_FOUND', message: 'Memory item not found.' } });
        return;
      }
      res.json({ memory: updated });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/:id', (req: AuthenticatedRequest, res) => {
    const deleted = memoryService.deleteMemory(req.authUser!.id, String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: { code: 'MEMORY_NOT_FOUND', message: 'Memory item not found.' } });
      return;
    }
    res.json({ ok: true });
  });

  router.delete('/', (req: AuthenticatedRequest, res) => {
    const deletedCount = memoryService.clearAllMemories(req.authUser!.id);
    res.json({ ok: true, deletedCount });
  });

  return router;
}
