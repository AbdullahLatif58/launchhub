import { randomUUID } from 'node:crypto';

export class UseCaseService {
  constructor({ prisma = null, store = null, userId = null }) {
    this.prisma = prisma;
    this.store = store;
    this.userId = userId;
  }

  async list() {
    if (this.prisma?.useCase) {
      const rows = await this.prisma.useCase.findMany({
        where: this.userId ? { userId: this.userId } : {},
        orderBy: { updatedAt: 'desc' },
      });
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        ...(r.details && typeof r.details === 'object' ? r.details : {}),
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }));
    }
    const items = Object.values(this.store?.data?.useCases || {}).filter(
      (item) => !this.userId || !item.userId || item.userId === this.userId,
    );
    return items.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }

  async get(id) {
    if (this.prisma?.useCase) {
      const r = await this.prisma.useCase.findFirst({
        where: { id, ...(this.userId ? { userId: this.userId } : {}) },
      });
      if (!r) return null;
      return {
        id: r.id,
        name: r.name,
        description: r.description,
        ...(r.details && typeof r.details === 'object' ? r.details : {}),
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      };
    }
    const item = this.store?.data?.useCases?.[id] || null;
    if (item && this.userId && item.userId && item.userId !== this.userId) return null;
    return item;
  }

  async save(payload, existingId = null) {
    const id = existingId || `usecase_${randomUUID()}`;
    const name = String(payload?.name || '').trim();
    if (!name) throw Object.assign(new Error('Use-case name is required.'), { status: 400 });
    const description = String(payload?.description || '');
    const nowIso = new Date().toISOString();
    const details = {
      category: payload?.category ?? '',
      targetAudience: String(payload?.targetAudience || ''),
      problemSolved: String(payload?.problemSolved || ''),
      features: Array.isArray(payload?.features) ? payload.features : [],
      languages: Array.isArray(payload?.languages) ? payload.languages : [],
      techStack: Array.isArray(payload?.techStack) ? payload.techStack : [],
      platforms: Array.isArray(payload?.platforms) ? payload.platforms : [],
      platformTypes: Array.isArray(payload?.platformTypes) ? payload.platformTypes : [],
      tags: Array.isArray(payload?.tags) ? payload.tags : [],
      loginMechanism: String(payload?.loginMechanism || 'existing_browser_session'),
      requiredInputs: Array.isArray(payload?.requiredInputs) ? payload.requiredInputs : [],
      optionalInputs: Array.isArray(payload?.optionalInputs) ? payload.optionalInputs : [],
      expectedWorkflow: String(payload?.expectedWorkflow || ''),
    };

    if (this.prisma?.useCase) {
      if (existingId && this.userId) {
        const owned = await this.prisma.useCase.findFirst({ where: { id, userId: this.userId }, select: { id: true } });
        if (!owned) throw Object.assign(new Error('Use case not found.'), { status: 404 });
      }
      const row = await this.prisma.useCase.upsert({
        where: { id },
        create: { id, userId: this.userId || null, name, description, details },
        update: { name, description, details },
      });
      return {
        id: row.id,
        name: row.name,
        description: row.description,
        ...details,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    }

    return this.store.mutate((data) => {
      if (!data.useCases) data.useCases = {};
      const prev = data.useCases[id];
      const record = {
        id,
        ...(this.userId ? { userId: this.userId } : {}),
        name,
        description,
        ...details,
        createdAt: prev?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      data.useCases[id] = record;
      return record;
    });
  }

  async remove(id) {
    if (this.prisma?.useCase) {
      const deleted = await this.prisma.useCase.deleteMany({
        where: { id, ...(this.userId ? { userId: this.userId } : {}) },
      });
      if (!deleted.count) throw Object.assign(new Error('Use case not found.'), { status: 404 });
      return { deleted: true, id };
    }
    return this.store.mutate((data) => {
      if (data.useCases?.[id]) delete data.useCases[id];
      return { deleted: true, id };
    });
  }
}
