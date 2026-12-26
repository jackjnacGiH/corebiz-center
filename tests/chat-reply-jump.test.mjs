import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { elements, mountComponent, settle, text } from './helpers/component-harness.mjs';

const chatSource = readFileSync(new URL('../frontend/src/pages/Chat.tsx', import.meta.url), 'utf8');

const room = (id) => ({
  id,
  channel: 'line',
  display_name: `Room ${id}`,
  status: 'assigned',
  unread_count: 0,
  customer_id: null,
  last_customer_message_at: null,
  last_message_at: '2026-12-26T03:00:00Z',
  created_at: '2026-12-25T00:00:00Z',
  updated_at: '2026-12-26T03:00:00Z',
  tags: [],
  auto_tags: [],
  metadata: {},
});

const supabase = {
  channel() {
    return {
      on() { return this; },
      subscribe() { return this; },
    };
  },
  removeChannel: async () => {},
};

const makeMsg = (id, content, createdAt, overrides = {}) => ({
  id,
  conversation_id: 'A',
  sender_type: 'agent',
  sender_name: 'jack',
  content_type: 'text',
  content,
  metadata: {},
  created_at: createdAt,
  ...overrides,
});

function renderRowViaHarness(rowNode) {
  const rowSource = chatSource.slice(chatSource.indexOf('function quotedSenderLabel('));
  const standalone = [
    "import React, { useState } from 'react';",
    "import { Bot, Image as ImageIcon, MessageSquare, User, Reply, AlertCircle, Check, CheckCheck, ThumbsUp, ThumbsDown, Sparkles, Loader2, X, FileText, Download } from 'lucide-react';",
    "import { cn } from '../lib/utils';",
    "import { useLanguage } from '../lib/i18n';",
    "const getOutboundReceiptStatus = () => 'sent';",
    "const isSafeLearningGuidanceForReview = () => true;",
    "const chatFeedbackApi = { submitFeedback: async () => ({}), createCandidateFromChat: async () => ({}) };",
    "const FileAttachment = () => null;",
    "const renderMessageContent = (c) => c;",
    rowSource.slice(0, rowSource.indexOf('\nfunction FileAttachment(')),
    'export default MessageRow;',
  ].join('\n');
  const h = mountComponent('frontend/src/pages/Chat.tsx', rowNode.props, {}, standalone);
  return h;
}

test('Chat.tsx wires jump-to-quoted-message, older-page lookup, and highlight pulse', () => {
  assert.match(chatSource, /data-message-id=\{msg\.id\}/);
  assert.match(chatSource, /scrollIntoView\(\{ behavior: 'smooth', block: 'center' \}\)/);
  assert.match(chatSource, /const \[highlightedMsgId, setHighlightedMsgId\] = useState<string \| null>\(null\);/);
  assert.match(chatSource, /ring-2 ring-indigo-500/);

  const layoutIdx = chatSource.indexOf('const pendingJumpId = pendingJumpMessageIdRef.current;');
  const preserveIdx = chatSource.indexOf('const preserve = preserveThreadScrollRef.current;', layoutIdx);
  const autoScrollIdx = chatSource.indexOf('scrollElement.scrollTo({', preserveIdx);
  assert.ok(layoutIdx > 0 && preserveIdx > layoutIdx && autoScrollIdx > preserveIdx,
    'pendingJumpId must run before preserveThreadScrollRef and auto-scroll-to-bottom');
});

test('MessageRow renders clickable quote button when reply_to.id exists and plain div for legacy quotes', () => {
  const jumped = [];
  const withId = renderRowViaHarness({
    props: {
      msg: makeMsg('m2', 'ใบเสนอราคา ครับ', '2026-12-26T03:00:00Z', {
        metadata: { reply_to: { id: 'm1', sender_type: 'agent', sender_name: 'jack', preview: 'QT2026120163.pdf' } },
      }),
      highlighted: false,
      onJumpToMessage: (id) => jumped.push(id),
    },
  });
  const quoteBtn = elements(withId.tree, (node) => node.type === 'button' && node.props?.title === 'ไปที่ข้อความต้นทาง')[0];
  assert.ok(quoteBtn, 'Expected clickable button for reply_to with id');
  quoteBtn.props.onClick();
  assert.deepEqual(jumped, ['m1']);
  withId.unmount();

  const legacy = renderRowViaHarness({
    props: {
      msg: makeMsg('m3', 'ตอบกลับเก่า', '2026-12-26T03:01:00Z', {
        metadata: { reply_to: { sender_type: 'customer', preview: 'ข้อความเดิมไม่มี id' } },
      }),
      highlighted: true,
      onJumpToMessage: (id) => jumped.push(id),
    },
  });
  const legacyBtn = elements(legacy.tree, (node) => node.type === 'button' && node.props?.title === 'ไปที่ข้อความต้นทาง')[0];
  assert.equal(legacyBtn, undefined, 'Legacy reply_to without id must not render as a button');
  const highlightedBubble = elements(legacy.tree, (node) => typeof node.props?.className === 'string' && node.props.className.includes('ring-2 ring-indigo-500'))[0];
  assert.ok(highlightedBubble, 'Expected ring-2 ring-indigo-500 when highlighted=true');
  legacy.unmount();
});

test('mounted Chat jumps to an already-loaded message and loads older pages when target is above current page', async () => {
  const listCalls = [];
  const oldTarget = makeMsg('m-old', 'เอกสารเก่า', '2026-12-25T09:00:00Z');
  const m1 = makeMsg('m1', 'ใบเสนอราคา PDF', '2026-12-26T02:59:00Z');
  const m2 = makeMsg('m2', 'ใบเสนอราคา ครับ', '2026-12-26T03:00:00Z', {
    metadata: { reply_to: { id: 'm1', sender_type: 'agent', sender_name: 'jack', preview: 'ใบเสนอราคา PDF' } },
  });
  const m3 = makeMsg('m3', 'อ้างอิงเอกสารเก่า', '2026-12-26T03:01:00Z', {
    metadata: { reply_to: { id: 'm-old', sender_type: 'agent', sender_name: 'jack', preview: 'เอกสารเก่า' } },
  });

  const h = mountComponent('frontend/src/pages/Chat.tsx', {}, {
    'react-router-dom': {
      useNavigate: () => () => {},
      useOutletContext: () => ({ setTopBarContent() {} }),
      useSearchParams: () => [new URLSearchParams(), () => {}],
    },
    '../lib/supabase': { supabase },
    '../lib/api': {
      chatProfileApi: {},
      chatInboxApi: {
        listConversations: async (_filters, onBase) => {
          const page = { conversations: [room('A')], hasMore: false, cursor: null };
          onBase?.(page);
          return page;
        },
        listMessages: async (_convId, opts) => {
          listCalls.push(opts);
          if (opts?.before) {
            return { messages: [oldTarget], hasMore: false };
          }
          return { messages: [m1, m2, m3], hasMore: true };
        },
        markRead: async () => true,
      },
    },
  });

  try {
    await settle();
    h.render();

    const roomBtn = elements(h.tree, (node) => node.type === 'button' && text(node).includes('Room A'))[0];
    assert.ok(roomBtn, 'Expected Room A button');
    roomBtn.props.onClick();
    h.render();
    await settle();
    h.render();
    await settle();
    h.render();

    const rows = () => elements(h.tree, (node) => node.props && 'onJumpToMessage' in node.props && 'onRegisterNode' in node.props);
    const initialRows = rows();
    assert.equal(initialRows.length, 3);

    const scrolled = [];
    const registerFake = (row) => {
      row.props.onRegisterNode(row.props.msg.id, {
        scrollIntoView: (opts) => scrolled.push({ id: row.props.msg.id, opts }),
      });
    };
    initialRows.forEach(registerFake);

    // 1) In-memory jump to m1
    const rowM2 = initialRows.find((r) => r.props.msg.id === 'm2');
    rowM2.props.onJumpToMessage('m1');
    h.render();
    assert.equal(scrolled.length, 1);
    assert.equal(scrolled[0].id, 'm1');
    assert.equal(scrolled[0].opts.behavior, 'smooth');
    assert.equal(scrolled[0].opts.block, 'center');
    assert.equal(rows().find((r) => r.props.msg.id === 'm1')?.props.highlighted, true);

    // 2) Older-page jump to m-old
    const rowM3 = rows().find((r) => r.props.msg.id === 'm3');
    rowM3.props.onJumpToMessage('m-old');
    await settle();
    h.render();

    const olderCall = listCalls.find((c) => c?.before);
    assert.ok(olderCall, 'Expected listMessages with before cursor to fetch older message');
    assert.equal(olderCall.before.id, 'm1');
    const loadedRows = rows();
    assert.equal(loadedRows.length, 4);
    assert.ok(loadedRows.some((r) => r.props.msg.id === 'm-old'));
  } finally {
    h.unmount();
  }
});
