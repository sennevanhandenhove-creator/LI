import type { ActionKind, ActionStatus, ContactStatus } from "@/lib/types";

const KIND_STYLES: Record<ActionKind, string> = {
  like: "bg-pink-50 text-pink-700",
  comment: "bg-brand-50 text-brand-700",
  connect: "bg-emerald-50 text-emerald-700",
};

const KIND_LABELS: Record<ActionKind, string> = {
  like: "Like",
  comment: "Comment",
  connect: "Connect",
};

export function KindBadge({ kind }: { kind: ActionKind }) {
  return <span className={`badge ${KIND_STYLES[kind]}`}>{KIND_LABELS[kind]}</span>;
}

const STATUS_STYLES: Record<ActionStatus, string> = {
  pending: "bg-slate-100 text-slate-600",
  approved: "bg-amber-50 text-amber-700",
  rejected: "bg-rose-50 text-rose-600",
  done: "bg-emerald-50 text-emerald-700",
};

export function StatusBadge({ status }: { status: ActionStatus }) {
  return <span className={`badge ${STATUS_STYLES[status]}`}>{status}</span>;
}

const CONTACT_STATUS_STYLES: Record<ContactStatus, string> = {
  new: "bg-slate-100 text-slate-600",
  queued: "bg-amber-50 text-amber-700",
  connect_sent: "bg-brand-50 text-brand-700",
  connected: "bg-emerald-50 text-emerald-700",
  nurturing: "bg-violet-50 text-violet-700",
  skipped: "bg-slate-100 text-slate-400",
};

const CONTACT_STATUS_LABELS: Record<ContactStatus, string> = {
  new: "New",
  queued: "Queued",
  connect_sent: "Invite sent",
  connected: "Connected",
  nurturing: "Nurturing",
  skipped: "Skipped",
};

export function ContactStatusBadge({ status }: { status: ContactStatus }) {
  return <span className={`badge ${CONTACT_STATUS_STYLES[status]}`}>{CONTACT_STATUS_LABELS[status]}</span>;
}

export function AudienceTags({ audiences }: { audiences: string[] }) {
  if (audiences.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {audiences.map((a) => (
        <span key={a} className="badge bg-slate-100 text-slate-600">
          {a}
        </span>
      ))}
    </div>
  );
}
