// security-baseline: mutations log actor, action, entity id, and timestamp —
// structured, no task content or titles in the log line.
export interface AuditMeta {
  deletedCount?: number;
}

export function audit(action: string, entityId: string, meta?: AuditMeta): void {
  const entry: {
    ts: string;
    actor: string;
    action: string;
    entityId: string;
    deletedCount?: number;
  } = {
    ts: new Date().toISOString(),
    actor: "local-user",
    action,
    entityId,
  };
  if (meta?.deletedCount !== undefined) {
    entry.deletedCount = meta.deletedCount;
  }
  console.log(JSON.stringify(entry));
}
