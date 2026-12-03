export const inboxReplyMessage = `m.sender IN ('customer', 'human') AND NOT m.inbox_hidden
  AND m.msg_type <> 'handoff' AND m.ui_payload->>'receiptId' IS NULL`;
