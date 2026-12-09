// "Message": opens (or starts) the chat with this person and goes to it on the Messages page.
//   A student:  <MessageButton />                         their current advisor
//   An advisor: <MessageButton studentId="58-1234" />     one of their advising students
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../lib/api.js';
import { Button, useToast } from '../../components/ui';

export function openChat(target = {}) {
  return api.post('/conversations', target).then((d) => d.conversation);
}

export function MessageButton({ studentId, size = 'sm', variant = 'secondary', children = 'Message' }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  async function open() {
    setBusy(true);
    try {
      const conversation = await openChat(studentId ? { studentId } : {});
      navigate(`/messages?c=${conversation.id}`);
    } catch (err) {
      toast.error(err.message);
      setBusy(false);
    }
  }

  return (
    <Button size={size} variant={variant} icon="messages" loading={busy} onClick={open}>
      {children}
    </Button>
  );
}
