import type { TicketStatus, TicketTopic } from "@/db/schema";

/** Shared by the store, admin and emails. */
export const TICKET_TOPIC_LABEL: Record<TicketTopic, string> = {
  order: "Order or Delivery",
  damaged: "Damaged or Missing Item",
  payment: "Payment or Refund",
  product: "Question About a Product",
  other: "Something Else",
};

/** Shopper's view: "open" means waiting for us. */
export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = { open: "Waiting for Reply", answered: "Replied", closed: "Closed" };
/** Admin's view of the same states. */
export const TICKET_STATUS_ADMIN: Record<TicketStatus, string> = { open: "Needs Reply", answered: "Replied", closed: "Closed" };

/** Pill colours (store and admin). */
export const TICKET_TONE: Record<TicketStatus, string> = {
  open: "bg-haldi-soft text-gold-ink",
  answered: "bg-mor-soft text-mor",
  closed: "bg-line text-ink-soft",
};

export const TICKET_BODY_MAX = 4000;
export const ticketNo = (id: number) => `#${id}`;
