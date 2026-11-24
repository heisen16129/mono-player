// MIoT 智能音箱插件 - 智能记忆调试 Handler

import { jsonResponse, parseQuery } from '@songloft/plugin-sdk';
import type { Router, HTTPRequest } from '@songloft/plugin-sdk';
import { MemoryService } from '../memory';
import type { ConfigManager } from '../config/manager';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function parseBody(req: HTTPRequest): Record<string, unknown> {
  if (!req.body) return {};
  try {
    const text = typeof req.body === 'string'
      ? req.body
      : String.fromCharCode.apply(null, Array.from(req.body as Uint8Array));
    const parsed = JSON.parse(text);
    return isObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function registerMemoryHandlers(
  router: Router,
  memoryService: MemoryService,
  configManager: ConfigManager,
): void {
  const ensureMemoryReady = async (): Promise<void> => {
    const config = await configManager.getConfig();
    await memoryService.setMaxRecords(config.voice_memory_max_records);
    await memoryService.init();
  };

  router.get('/memory', async (_req: HTTPRequest) => {
    try {
      await ensureMemoryReady();
      const config = await configManager.getConfig();
      const records = memoryService.list().map(record => ({
        id: record.id,
        query: record.query || record.normalizedQuery,
        normalizedQuery: record.normalizedQuery,
        type: record.type,
        songId: record.songId,
        songName: record.songName || '',
        artist: record.artist || '',
        playlistId: record.playlistId,
        playlistName: record.playlistName,
        songIndex: record.songIndex,
        hitCount: record.hitCount,
        successCount: record.successCount,
        failureCount: record.failureCount,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        lastUsedAt: record.lastUsedAt,
      }));
      return jsonResponse({
        success: true,
        data: {
          enabled: config.voice_memory_enabled,
          max_records: config.voice_memory_max_records,
          count: records.length,
          records,
        },
      });
    } catch (error) {
      songloft.log.warn('[MemoryHandler] list failed: ' + String(error));
      return jsonResponse({ success: false, error: '读取语音记忆失败' }, 500);
    }
  });

  router.get('/memory/stats', async (_req: HTTPRequest) => {
    try {
      await ensureMemoryReady();
      await memoryService.listAmbiguities();
      return jsonResponse({ success: true, data: memoryService.getStats() });
    } catch (error) {
      songloft.log.warn('[MemoryHandler] stats failed: ' + String(error));
      return jsonResponse({ success: false, error: '读取语音记忆统计失败' }, 500);
    }
  });

  router.get('/memory/entities', async (_req: HTTPRequest) => {
    try {
      await ensureMemoryReady();
      await memoryService.listAmbiguities();
      return jsonResponse({
        success: true,
        data: {
          stats: memoryService.getStats(),
          entities: memoryService.listEntities(),
          unclassified: memoryService.listUnclassified(),
        },
      });
    } catch (error) {
      songloft.log.warn('[MemoryHandler] entities failed: ' + String(error));
      return jsonResponse({ success: false, error: '读取歌曲记忆实体失败' }, 500);
    }
  });

  router.post('/memory/aliases', async (req: HTTPRequest) => {
    try {
      await ensureMemoryReady();
      const body = parseBody(req);
      const canonicalKey = typeof body.canonicalKey === 'string' ? body.canonicalKey : '';
      const alias = typeof body.alias === 'string' ? body.alias : '';
      if (!canonicalKey || !alias) {
        return jsonResponse({ success: false, error: '缺少 canonicalKey 或 alias' }, 400);
      }
      const result = await memoryService.addManualAlias(canonicalKey, alias);
      if (!result.ok) {
        const status = result.error?.startsWith('保存') ? 500 : 400;
        return jsonResponse({ success: false, error: result.error || '添加别名失败' }, status);
      }
      return jsonResponse({ success: true, data: { record: result.record, stats: memoryService.getStats() } });
    } catch (error) {
      songloft.log.warn('[MemoryHandler] add alias failed: ' + String(error));
      return jsonResponse({ success: false, error: '添加别名失败' }, 500);
    }
  });

  router.delete('/memory/aliases', async (req: HTTPRequest) => {
    try {
      await ensureMemoryReady();
      const query = parseQuery(req.query);
      if (!query.canonicalKey || !query.recordId) {
        return jsonResponse({ success: false, error: '缺少 canonicalKey 或 recordId' }, 400);
      }
      if (!(await memoryService.deleteEntityAlias(query.canonicalKey, query.recordId))) {
        return jsonResponse({ success: false, error: '删除用户说法失败，原记录已保留' }, 500);
      }
      return jsonResponse({ success: true, data: { stats: memoryService.getStats() } });
    } catch (error) {
      songloft.log.warn('[MemoryHandler] delete alias failed: ' + String(error));
      return jsonResponse({ success: false, error: '删除用户说法失败' }, 500);
    }
  });

  router.delete('/memory/entity', async (req: HTTPRequest) => {
    try {
      await ensureMemoryReady();
      const query = parseQuery(req.query);
      if (!query.canonicalKey) {
        return jsonResponse({ success: false, error: '缺少 canonicalKey' }, 400);
      }
      if (!(await memoryService.deleteEntity(query.canonicalKey))) {
        return jsonResponse({ success: false, error: '删除歌曲记忆失败，原记录已保留' }, 500);
      }
      return jsonResponse({ success: true, data: { stats: memoryService.getStats() } });
    } catch (error) {
      songloft.log.warn('[MemoryHandler] delete entity failed: ' + String(error));
      return jsonResponse({ success: false, error: '删除歌曲记忆失败' }, 500);
    }
  });

  router.get('/memory/ambiguous', async (_req: HTTPRequest) => {
    try {
      await ensureMemoryReady();
      const records = await memoryService.listAmbiguities();
      return jsonResponse({ success: true, data: { count: records.length, records } });
    } catch (error) {
      songloft.log.warn('[MemoryHandler] ambiguities failed: ' + String(error));
      return jsonResponse({ success: false, error: '读取歧义记录失败' }, 500);
    }
  });

  router.delete('/memory', async (req: HTTPRequest) => {
    try {
      await ensureMemoryReady();
      const query = parseQuery(req.query);
      const id = query.id;
      if (!id) {
        return jsonResponse({ success: false, error: '缺少记忆 id' }, 400);
      }
      if (!memoryService.findById(id)) {
        return jsonResponse({ success: false, error: '未找到该条记忆' }, 404);
      }
      if (!(await memoryService.deleteById(id))) {
        return jsonResponse({ success: false, error: '删除记忆失败，原记录已保留' }, 500);
      }
      return jsonResponse({ success: true, data: { id, count: memoryService.count() } });
    } catch (error) {
      songloft.log.warn('[MemoryHandler] delete failed: ' + String(error));
      return jsonResponse({ success: false, error: '删除记忆失败' }, 500);
    }
  });

  router.delete('/memory/all', async (_req: HTTPRequest) => {
    try {
      await ensureMemoryReady();
      if (!(await memoryService.clear())) {
        return jsonResponse({ success: false, error: '清空记忆失败，原记录已保留' }, 500);
      }
      const ambiguitiesCleared = await memoryService.clearAmbiguities();
      return jsonResponse({
        success: true,
        data: { count: 0 },
        ...(!ambiguitiesCleared ? { warning: '记忆已清空，但歧义记录清理失败' } : {}),
      });
    } catch (error) {
      songloft.log.warn('[MemoryHandler] clear failed: ' + String(error));
      return jsonResponse({ success: false, error: '清空记忆失败' }, 500);
    }
  });

}
