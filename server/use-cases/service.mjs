import { randomUUID } from 'node:crypto';

export class UseCaseService {
  constructor({ prisma = null, store = null }) {
    this.prisma = prisma;
    this.store = store;
  }

  async list() {
    if (this.prisma?.useCase) {
      const rows = await this.prisma.useCase.findMany({ orderBy: { updatedAt: 'desc' } });
      return rows.map((r) => ({
        id: r.id,
        name: r.name,
        description: r.description,
        ...(r.details && typeof r.details === 'object' ? r.details : {}),
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      }));
    }
    const items = Object.values(this.store?.data?.useCases || {});
    return items.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  }

  async get(id) {
    if (this.prisma?.useCase) {
      const r = await this.prisma.useCase.findUnique({ where: { id } });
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
    return this.store?.data?.useCases?.[id] || null;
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
      frameworks: Array.isArray(payload?.frameworks) ? payload.frameworks : [],
      libraries: Array.isArray(payload?.libraries) ? payload.libraries : [],
      databases: Array.isArray(payload?.databases) ? payload.databases : [],
      hosting: Array.isArray(payload?.hosting) ? payload.hosting : [],
      platforms: Array.isArray(payload?.platforms) ? payload.platforms : [],
      platformTypes: Array.isArray(payload?.platformTypes) ? payload.platformTypes : [],
      tags: Array.isArray(payload?.tags) ? payload.tags : [],
      loginMechanism: String(payload?.loginMechanism || 'existing_browser_session'),
      requiredInputs: Array.isArray(payload?.requiredInputs) ? payload.requiredInputs : [],
      optionalInputs: Array.isArray(payload?.optionalInputs) ? payload.optionalInputs : [],
      expectedWorkflow: String(payload?.expectedWorkflow || ''),
    };

    if (this.prisma?.useCase) {
      const row = await this.prisma.useCase.upsert({
        where: { id },
        create: { id, name, description, details },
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
      await this.prisma.useCase.delete({ where: { id } }).catch(() => null);
      return { deleted: true, id };
    }
    return this.store.mutate((data) => {
      if (data.useCases?.[id]) delete data.useCases[id];
      return { deleted: true, id };
    });
  }
}
