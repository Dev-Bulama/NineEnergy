/** Append an audit-log entry. Never pass secrets in before/after. */
export function audit(
  db,
  req,
  { actorId, action, entityType = null, entityId = null, before = null, after = null },
) {
  if (req && typeof req === 'object') req.audited = true;
  return db('audit_logs').insert({
    actor_id: actorId ?? req?.user?.id ?? null,
    action,
    entity_type: entityType,
    entity_id: entityId == null ? null : String(entityId),
    before: before == null ? null : JSON.stringify(before),
    after: after == null ? null : JSON.stringify(after),
    ip: req?.ip ?? null,
    user_agent: req?.get?.('user-agent')?.slice(0, 255) ?? null,
    request_id: req?.id ?? null,
  });
}
