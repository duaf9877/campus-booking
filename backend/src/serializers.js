const toUser = (r) => ({ id: r.id, name: r.name, email: r.email, role: r.role, createdAt: r.created_at });

/** Static (cacheable) event fields. seatsLeft is merged separately. */
const toEventStatic = (r) => ({
  id: r.id,
  title: r.title,
  description: r.description,
  venue: r.venue,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  capacity: r.capacity,
  status: r.status,
  createdBy: r.created_by,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const toEvent = (r) => ({ ...toEventStatic(r), seatsLeft: r.seats_left });

const toReservation = (r) => {
  const out = {
    id: r.id,
    eventId: r.event_id,
    studentId: r.student_id,
    seats: r.seats,
    status: r.status,
    decidedBy: r.decided_by,
    cancelledReason: r.cancelled_reason,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
  if (r.event_title !== undefined) out.eventTitle = r.event_title;
  if (r.student_name !== undefined) out.studentName = r.student_name;
  return out;
};

module.exports = { toUser, toEventStatic, toEvent, toReservation };
