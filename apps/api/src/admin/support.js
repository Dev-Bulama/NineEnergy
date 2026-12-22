import { HttpError } from '../lib/errors.js';
import { audit } from '../auth/audit.js';
import { getSetting } from '../services/settings.js';
import { getTicket, replyTicket } from '../support/tickets.js';
import { notifyLater } from '../notifications/index.js';

/** Admin › Support: the ticket inbox, assignment, statuses, SLA timers and canned replies. */

const name = (first, last) => [first, last].filter(Boolean).join(' ');
const escapeLike = (q) => `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
const OPEN = ['open', 'awaiting_support', 'awaiting_customer'];

/**
 * SLA: when the ball is in support's court, a reply is due `hours[priority]` after the
 * customer's last message. Other statuses have no timer.
 */
export function slaFor(ticket, hours, now = new Date()) {
  if (!['open', 'awaiting_support'].includes(ticket.status)) return null;
  const h = Number(hours?.[ticket.priority] ?? hours?.normal ?? 8);
  const dueAt = new Date(new Date(ticket.last_message_at).getTime() + h * 3_600_000);
  return { dueAt, breached: now > dueAt, minutesLeft: Math.round((dueAt - now) / 60_000) };
}

/** Staff who can work tickets (for the assignment picker). */
export async function supportAgents(db) {
  const rows = await db('users as u')
    .join('user_roles as ur', 'ur.user_id', 'u.id')
    .join('role_permissions as rp', 'rp.role_id', 'ur.role_id')
    .join('permissions as p', 'p.id', 'rp.permission_id')
    .where('p.key', 'support.manage')
    .where('u.status', 'active')
    .distinct('u.id', 'u.public_id', 'u.first_name', 'u.last_name')
    .orderBy('u.first_name');
  return rows.map((u) => ({ id: u.public_id, name: name(u.first_name, u.last_name), _id: u.id }));
}

function inboxQuery(db, me, { status, assignee, priority, category, q, repliedBy }) {
  const query = db('support_tickets as k')
    .join('users as u', 'u.id', 'k.user_id')
    .leftJoin('users as a', 'a.id', 'k.assigned_to');
  if (status === 'open') query.whereIn('k.status', OPEN);
  else if (status) query.where('k.status', status);
  if (assignee === 'me') query.where('k.assigned_to', me.id);
  else if (assignee === 'unassigned') query.whereNull('k.assigned_to');
  else if (assignee) query.where('a.public_id', assignee);
  if (priority) query.where('k.priority', priority);
  if (category) query.where('k.category', category);
  // Supervisors: tickets a given staff member wrote on (replies or internal notes).
  if (repliedBy)
    query.whereExists(
      db('ticket_messages as rm')
        .join('users as ru', 'ru.id', 'rm.author_id')
        .whereRaw('rm.ticket_id = k.id')
        .where('rm.from_staff', true)
        .where('ru.public_id', repliedBy)
        .select(db.raw('1')),
    );
  if (q) {
    const like = escapeLike(q);
    query.where((w) =>
      w
        .where('k.reference', q.toUpperCase())
        .orWhere('k.subject', 'like', like)
        .orWhere('u.email', 'like', like)
        .orWhereRaw("CONCAT(u.first_name, ' ', u.last_name) LIKE ?", [like]),
    );
  }
  return query;
}

export async function listInbox(db, me, filters) {
  const { page = 1, pageSize = 25 } = filters;
  const hours = await getSetting(db, 'support.sla');
  const base = inboxQuery(db, me, filters);
  const [{ n }] = await base.clone().count({ n: '*' });
  const rows = await base
    .clone()
    // Waiting on support first, oldest wait first; everything else newest first.
    .orderByRaw("FIELD(k.status, 'awaiting_support', 'open') DESC")
    .orderByRaw("CASE WHEN k.status IN ('awaiting_support','open') THEN k.last_message_at END ASC")
    .orderBy('k.last_message_at', 'desc')
    .offset((page - 1) * pageSize)
    .limit(pageSize)
    .select(
      'k.*',
      'u.public_id as user_public_id',
      'u.first_name',
      'u.last_name',
      'u.email',
      'a.public_id as assignee_id',
      'a.first_name as assignee_first',
      'a.last_name as assignee_last',
    );

  // Queue counters are global (ignoring filters) so the tabs always tell the truth.
  const waiting = await db('support_tickets')
    .whereIn('status', ['open', 'awaiting_support'])
    .select('id', 'status', 'priority', 'last_message_at', 'assigned_to');
  const counts = await db('support_tickets').groupBy('status').select('status').count({ n: '*' });
  const byStatus = Object.fromEntries(counts.map((c) => [c.status, Number(c.n)]));
  return {
    total: Number(n),
    page,
    pageSize,
    summary: {
      open: OPEN.reduce((s, k) => s + (byStatus[k] || 0), 0),
      awaitingSupport: waiting.length,
      breached: waiting.filter((t) => slaFor(t, hours)?.breached).length,
      unassigned: waiting.filter((t) => !t.assigned_to).length,
      mine: waiting.filter((t) => Number(t.assigned_to) === Number(me.id)).length,
      byStatus,
    },
    items: rows.map((k) => ({
      reference: k.reference,
      subject: k.subject,
      category: k.category,
      status: k.status,
      priority: k.priority,
      user: { id: k.user_public_id, name: name(k.first_name, k.last_name), email: k.email },
      assignee: k.assignee_id
        ? { id: k.assignee_id, name: name(k.assignee_first, k.assignee_last) }
        : null,
      sla: slaFor(k, hours),
      lastMessageAt: k.last_message_at,
      createdAt: k.created_at,
    })),
  };
}

async function loadTicket(db, reference) {
  const k = await db('support_tickets')
    .where({ reference: String(reference).slice(0, 20) })
    .first();
  if (!k) throw new HttpError(404, 'NOT_FOUND', 'Ticket not found.');
  return k;
}

export async function ticketDetail(db, me, reference) {
  const k = await loadTicket(db, reference);
  const hours = await getSetting(db, 'support.sla');
  const [ticket, customer, assignee, recent] = await Promise.all([
    getTicket(db, me, reference, { staff: true }),
    db('users as u')
      .leftJoin('wallets as w', 'w.user_id', 'u.id')
      .where('u.id', k.user_id)
      .first(
        'u.public_id',
        'u.first_name',
        'u.last_name',
        'u.email',
        'u.phone',
        'u.status',
        'u.kyc_tier',
        'u.created_at',
        'w.balance',
      ),
    k.assigned_to
      ? db('users').where({ id: k.assigned_to }).first('public_id', 'first_name', 'last_name')
      : null,
    db('support_tickets')
      .where({ user_id: k.user_id })
      .whereNot({ id: k.id })
      .orderBy('id', 'desc')
      .limit(5)
      .select('reference', 'subject', 'status', 'created_at'),
  ]);
  const timeline = await ticketTimeline(db, k);
  return {
    ...ticket,
    timeline,
    priority: k.priority,
    sla: slaFor(k, hours),
    assignee: assignee
      ? { id: assignee.public_id, name: name(assignee.first_name, assignee.last_name) }
      : null,
    customer: {
      id: customer.public_id,
      name: name(customer.first_name, customer.last_name),
      email: customer.email,
      phone: customer.phone,
      status: customer.status,
      kycTier: customer.kyc_tier,
      balance: customer.balance == null ? null : Number(customer.balance),
      joinedAt: customer.created_at,
    },
    otherTickets: recent.map((t) => ({
      reference: t.reference,
      subject: t.subject,
      status: t.status,
      createdAt: t.created_at,
    })),
  };
}

const STATUS_LABEL = {
  open: 'Open',
  awaiting_customer: 'Waiting on customer',
  awaiting_support: 'Waiting on support',
  resolved: 'Resolved',
  closed: 'Closed',
};

/**
 * Who did what on a ticket, from the audit log: assignments, status and priority changes,
 * replies and internal notes, with the staff member's name. Newest last.
 */
async function ticketTimeline(db, k) {
  const rows = await db('audit_logs as l')
    .leftJoin('users as u', 'u.id', 'l.actor_id')
    .where({ 'l.entity_type': 'support_ticket', 'l.entity_id': k.reference })
    .orderBy('l.id')
    .limit(200)
    .select('l.action', 'l.before', 'l.after', 'l.created_at', 'u.first_name', 'u.last_name');
  const ids = new Set();
  const parsed = rows.map((r) => {
    const before = parseJson(r.before);
    const after = parseJson(r.after);
    for (const x of [before?.assignedTo, after?.assignedTo]) if (x) ids.add(Number(x));
    return { ...r, before, after };
  });
  const people = Object.fromEntries(
    (
      await db('users')
        .whereIn('id', [...ids])
        .select('id', 'first_name', 'last_name')
    ).map((u) => [Number(u.id), name(u.first_name, u.last_name)]),
  );
  const out = [{ at: k.created_at, actor: null, text: 'Customer opened the ticket' }];
  for (const r of parsed) {
    const actor = name(r.first_name, r.last_name) || 'System';
    const b = r.before || {};
    const a = r.after || {};
    const changes = [];
    if (r.action === 'tickets.reply') changes.push('replied to the customer');
    if (r.action === 'tickets.note') changes.push('added an internal note');
    if (b.assignedTo !== a.assignedTo && a.assignedTo !== undefined)
      changes.push(
        a.assignedTo
          ? `assigned it to ${people[a.assignedTo] || 'a staff member'}`
          : 'unassigned it',
      );
    if (b.status !== a.status && a.status) changes.push(`set status to ${STATUS_LABEL[a.status]}`);
    if (b.priority !== a.priority && a.priority) changes.push(`set priority to ${a.priority}`);
    if (changes.length) out.push({ at: r.created_at, actor, text: changes.join(', ') });
  }
  return out;
}

function parseJson(v) {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

/** A staff-only note on a ticket: the customer isn't told and never sees it. */
export async function addInternalNote(db, req, reference, { message }) {
  const k = await loadTicket(db, reference);
  await db('ticket_messages').insert({
    ticket_id: k.id,
    author_id: req.user.id,
    from_staff: true,
    internal: true,
    body: message,
  });
  await audit(db, req, {
    action: 'tickets.note',
    entityType: 'support_ticket',
    entityId: k.reference,
    before: snapshot(k),
    after: snapshot(k),
  });
  return ticketDetail(db, req.user, reference);
}

/**
 * Supervisors: each staff member's ticket work over a period — replies, internal notes,
 * tickets touched, average first response, what's assigned to them now — and their latest
 * replies word for word.
 */
export async function staffActivity(db, { days = 30 } = {}) {
  const since = new Date(Date.now() - days * 86_400_000);
  const agents = await supportAgents(db);
  const authors = await db('ticket_messages as m')
    .join('users as u', 'u.id', 'm.author_id')
    .where('m.from_staff', true)
    .where('m.created_at', '>=', since)
    .groupBy('m.author_id', 'u.public_id', 'u.first_name', 'u.last_name')
    .select(
      'm.author_id',
      'u.public_id',
      'u.first_name',
      'u.last_name',
      db.raw('SUM(CASE WHEN m.internal THEN 0 ELSE 1 END) as replies'),
      db.raw('SUM(CASE WHEN m.internal THEN 1 ELSE 0 END) as notes'),
      db.raw('COUNT(DISTINCT m.ticket_id) as tickets'),
    );
  // First response: the first staff reply on tickets opened in the period, and who sent it.
  const firsts = await db('support_tickets as k')
    .join('ticket_messages as m', 'm.ticket_id', 'k.id')
    .where('k.created_at', '>=', since)
    .where('m.from_staff', true)
    .where('m.internal', false)
    .groupBy('k.id', 'k.created_at')
    .select('k.id', 'k.created_at', db.raw('MIN(m.id) as first_id'));
  const firstRows = firsts.length
    ? await db('ticket_messages')
        .whereIn(
          'id',
          firsts.map((f) => f.first_id),
        )
        .select('id', 'author_id', 'created_at')
    : [];
  const opened = Object.fromEntries(firsts.map((f) => [Number(f.first_id), f.created_at]));
  const firstBy = {};
  for (const m of firstRows) {
    const mins = (new Date(m.created_at) - new Date(opened[Number(m.id)])) / 60_000;
    (firstBy[Number(m.author_id)] ||= []).push(mins);
  }
  const assigned = await db('support_tickets')
    .whereIn('status', OPEN)
    .whereNotNull('assigned_to')
    .groupBy('assigned_to')
    .select('assigned_to')
    .count({ n: '*' });
  const assignedBy = Object.fromEntries(assigned.map((a) => [Number(a.assigned_to), Number(a.n)]));

  const byId = new Map();
  for (const a of agents)
    byId.set(Number(a._id), { id: a.id, name: a.name, replies: 0, notes: 0, tickets: 0 });
  for (const r of authors) {
    const row = byId.get(Number(r.author_id)) || {
      id: r.public_id,
      name: name(r.first_name, r.last_name),
    };
    Object.assign(row, {
      replies: Number(r.replies),
      notes: Number(r.notes),
      tickets: Number(r.tickets),
    });
    byId.set(Number(r.author_id), row);
  }
  const staff = [...byId.entries()].map(([uid, row]) => {
    const f = firstBy[uid] || [];
    return {
      ...row,
      openAssigned: assignedBy[uid] || 0,
      firstResponses: f.length,
      avgFirstResponseMinutes: f.length
        ? Math.round(f.reduce((s, x) => s + x, 0) / f.length)
        : null,
    };
  });
  staff.sort((a, b) => b.replies - a.replies || a.name.localeCompare(b.name));
  return { days, since, staff };
}

/** One staff member's latest ticket messages (replies and notes), newest first. */
export async function staffMessages(db, staffPublicId, { page = 1, pageSize = 20 } = {}) {
  const who = await db('users')
    .where({ public_id: staffPublicId })
    .first('id', 'first_name', 'last_name');
  if (!who) throw new HttpError(404, 'NOT_FOUND', 'Staff member not found.');
  const base = db('ticket_messages as m')
    .join('support_tickets as k', 'k.id', 'm.ticket_id')
    .join('users as c', 'c.id', 'k.user_id')
    .where('m.author_id', who.id)
    .where('m.from_staff', true);
  const [{ n }] = await base.clone().count({ n: '*' });
  const rows = await base
    .orderBy('m.id', 'desc')
    .offset((page - 1) * pageSize)
    .limit(pageSize)
    .select(
      'm.id',
      'm.body',
      'm.internal',
      'm.created_at',
      'k.reference',
      'k.subject',
      'k.status',
      'c.first_name',
      'c.last_name',
    );
  return {
    staff: { id: staffPublicId, name: name(who.first_name, who.last_name) },
    total: Number(n),
    page,
    pageSize,
    items: rows.map((m) => ({
      id: Number(m.id),
      body: m.body,
      internal: Boolean(m.internal),
      createdAt: m.created_at,
      ticket: {
        reference: m.reference,
        subject: m.subject,
        status: m.status,
        customer: name(m.first_name, m.last_name),
      },
    })),
  };
}

const snapshot = (k) => ({
  status: k.status,
  priority: k.priority,
  assignedTo: k.assigned_to == null ? null : Number(k.assigned_to),
});

export async function staffReply(db, req, reference, { message, status, attachments }) {
  const k = await loadTicket(db, reference);
  await replyTicket(db, req.user, reference, { message, attachments }, { staff: true });
  if (status && status !== 'awaiting_customer')
    await db('support_tickets').where({ id: k.id }).update({ status });
  const after = await loadTicket(db, reference);
  await audit(db, req, {
    action: 'tickets.reply',
    entityType: 'support_ticket',
    entityId: k.reference,
    before: snapshot(k),
    after: snapshot(after),
  });
  return ticketDetail(db, req.user, reference);
}

export async function updateTicket(db, req, reference, input) {
  const k = await loadTicket(db, reference);
  const row = {};
  if (input.status) row.status = input.status;
  if (input.priority) row.priority = input.priority;
  let newAssignee = null;
  if (input.assignedTo !== undefined) {
    if (input.assignedTo === null) row.assigned_to = null;
    else {
      newAssignee = (await supportAgents(db)).find((a) => a.id === input.assignedTo);
      if (!newAssignee)
        throw new HttpError(422, 'VALIDATION_ERROR', 'Pick someone on the support team.', {
          fields: { assignedTo: 'Not a support agent' },
        });
      row.assigned_to = newAssignee._id;
    }
  }
  if (!Object.keys(row).length) return ticketDetail(db, req.user, reference);
  await db('support_tickets').where({ id: k.id }).update(row);
  const after = await loadTicket(db, reference);
  await audit(db, req, {
    action: 'tickets.update',
    entityType: 'support_ticket',
    entityId: k.reference,
    before: snapshot(k),
    after: snapshot(after),
  });
  if (row.status === 'resolved' && k.status !== 'resolved')
    notifyLater(
      db,
      k.user_id,
      {
        category: 'support',
        type: 'ticket_resolved',
        title: `${k.reference} resolved`,
        body: `We’ve marked “${k.subject}” as resolved. Reply if you still need help.`,
        link: `/app/support/${k.reference}`,
      },
      { email: true },
    );
  if (newAssignee && Number(newAssignee._id) !== Number(req.user.id))
    notifyLater(db, newAssignee._id, {
      category: 'support',
      type: 'ticket_assigned',
      title: `${k.reference} assigned to you`,
      body: k.subject,
      link: `/admin/support/${k.reference}`,
    });
  return ticketDetail(db, req.user, reference);
}

// ── Canned replies ──

const serializeCanned = (c) => ({
  id: c.id,
  title: c.title,
  body: c.body,
  updatedAt: c.updated_at,
});

export async function listCanned(db) {
  return (await db('canned_replies').orderBy('title')).map(serializeCanned);
}

async function getCanned(db, id) {
  const c = await db('canned_replies').where({ id }).first();
  if (!c) throw new HttpError(404, 'NOT_FOUND', 'Canned reply not found.');
  return serializeCanned(c);
}

export async function createCanned(db, req, { title, body }) {
  const [id] = await db('canned_replies').insert({ title, body, created_by: req.user.id });
  const after = await getCanned(db, id);
  await audit(db, req, {
    action: 'canned_reply.create',
    entityType: 'canned_reply',
    entityId: id,
    after,
  });
  return after;
}

export async function updateCanned(db, req, id, input) {
  const before = await getCanned(db, id);
  await db('canned_replies').where({ id }).update(input);
  const after = await getCanned(db, id);
  await audit(db, req, {
    action: 'canned_reply.update',
    entityType: 'canned_reply',
    entityId: id,
    before,
    after,
  });
  return after;
}

export async function deleteCanned(db, req, id) {
  const before = await getCanned(db, id);
  await db('canned_replies').where({ id }).del();
  await audit(db, req, {
    action: 'canned_reply.delete',
    entityType: 'canned_reply',
    entityId: id,
    before,
  });
}
