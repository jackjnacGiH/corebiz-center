import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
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
  last_message_at: '2026-10-01',
  created_at: '2026-10-01',
  updated_at: '2026-10-01',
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

function compileReadStoredPanelOpen(windowObj) {
  const start = chatSource.indexOf("const CHAT_INBOX_PANEL_STORAGE_KEY");
  const fnStart = chatSource.indexOf('function readStoredPanelOpen(');
  assert.ok(start >= 0 && fnStart > start, 'Expected panel storage constants in Chat.tsx');
  const fnEnd = chatSource.indexOf('\n}', fnStart) + 2;
  const block = [
    chatSource.slice(start, chatSource.indexOf('\n', chatSource.indexOf('CHAT_PROFILE_PANEL_STORAGE_KEY')) + 1),
    chatSource.slice(fnStart, fnEnd),
    'export { CHAT_INBOX_PANEL_STORAGE_KEY, CHAT_PROFILE_PANEL_STORAGE_KEY, readStoredPanelOpen };',
  ].join('\n');
  const compiled = ts.transpileModule(block, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  runInNewContext(compiled, { exports, window: windowObj });
  return exports;
}

test('Chat.tsx defines panel storage keys, defaults to true, and persists to localStorage', () => {
  assert.match(chatSource, /const CHAT_INBOX_PANEL_STORAGE_KEY = 'corebiz\.chat\.showInboxPanel';/);
  assert.match(chatSource, /const CHAT_PROFILE_PANEL_STORAGE_KEY = 'corebiz\.chat\.showProfilePanel';/);
  assert.match(chatSource, /useState<boolean>\(\(\) =>\s*readStoredPanelOpen\(CHAT_INBOX_PANEL_STORAGE_KEY, true\)/);
  assert.match(chatSource, /useState<boolean>\(\(\) =>\s*readStoredPanelOpen\(CHAT_PROFILE_PANEL_STORAGE_KEY, true\)/);
  assert.match(chatSource, /window\.localStorage\.setItem\(CHAT_INBOX_PANEL_STORAGE_KEY, String\(showInboxPanel\)\)/);
  assert.match(chatSource, /window\.localStorage\.setItem\(CHAT_PROFILE_PANEL_STORAGE_KEY, String\(showProfilePanel\)\)/);

  const missingWindow = compileReadStoredPanelOpen(undefined);
  assert.equal(missingWindow.readStoredPanelOpen(missingWindow.CHAT_INBOX_PANEL_STORAGE_KEY, true), true);

  const throwingStorage = compileReadStoredPanelOpen({
    localStorage: {
      getItem() { throw new Error('blocked'); },
    },
  });
  assert.equal(throwingStorage.readStoredPanelOpen(throwingStorage.CHAT_INBOX_PANEL_STORAGE_KEY, true), true);

  const store = new Map([
    ['corebiz.chat.showInboxPanel', 'false'],
    ['corebiz.chat.showProfilePanel', 'true'],
  ]);
  const working = compileReadStoredPanelOpen({
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
    },
  });
  assert.equal(working.readStoredPanelOpen('corebiz.chat.showInboxPanel', true), false);
  assert.equal(working.readStoredPanelOpen('corebiz.chat.showProfilePanel', true), true);
  assert.equal(working.readStoredPanelOpen('corebiz.chat.missing', true), true);
});

test('Chat.tsx renders PanelLeft & PanelRight toggles in topBarContent.actions and wires collapsible panel classes', () => {
  assert.match(chatSource, /import\s*\{[\s\S]*\bPanelLeft\b[\s\S]*\bPanelRight\b[\s\S]*\}\s*from 'lucide-react';/);
  assert.match(chatSource, /\[loadConvs, loadingList, showInboxPanel, showProfilePanel, t\.chat\.subtitle, t\.chat\.title\]/);
  assert.match(chatSource, /showInboxPanel \? 'md:flex' : 'md:hidden'/);
  assert.match(chatSource, /showProfilePanel \? 'hidden md:flex' : 'hidden'/);
  assert.match(chatSource, /flex-1 min-w-0 flex-col gap-0 py-0 overflow-hidden/);
  assert.match(chatSource, /!showInboxPanel &&[\s\S]*แสดงรายการ Inbox/);
});

test('Chat.tsx places 2-row composer toolbar with all 7 controls above the full-width input row without overflow-x-auto', () => {
  const toolbarIdx = chatSource.indexOf('data-testid="chat-composer-toolbar"');
  const inputRowIdx = chatSource.indexOf('data-testid="chat-composer-input-row"');
  assert.ok(toolbarIdx > 0, 'Expected chat-composer-toolbar in Chat.tsx');
  assert.ok(inputRowIdx > toolbarIdx, 'Expected chat-composer-toolbar before chat-composer-input-row');

  const toolbarSection = chatSource.slice(toolbarIdx - 120, inputRowIdx);
  assert.match(toolbarSection, /flex-wrap/);
  assert.doesNotMatch(toolbarSection, /overflow-x-auto/);
  for (const control of [
    '<EmojiButton',
    'fileInputRef.current?.click()',
    'docInputRef.current?.click()',
    'handleCaptureScreen()',
    '<QuickReplyButton',
    '<ProductCardButton',
    '<StickerButton',
  ]) {
    assert.ok(toolbarSection.includes(control), `Expected ${control} inside chat-composer-toolbar`);
  }

  const inputRowSection = chatSource.slice(inputRowIdx, chatSource.indexOf('</form>', inputRowIdx));
  assert.match(inputRowSection, /<textarea[\s\S]*className="flex-1 min-w-0 /);
  assert.match(inputRowSection, /type="submit"/);
});

test('mounted Chat toggles left inbox and right profile panels independently and renders 2-row composer', async () => {
  let topBar = null;
  const setTopBarContent = (next) => {
    topBar = typeof next === 'function' ? next(topBar) : next;
  };
  const h = mountComponent('frontend/src/pages/Chat.tsx', {}, {
    'react-router-dom': {
      useNavigate: () => () => {},
      useOutletContext: () => ({ setTopBarContent }),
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
        listMessages: async () => ({ messages: [], hasMore: false }),
        markRead: async () => true,
      },
    },
  });

  await settle();
  h.render();

  assert.ok(topBar?.actions, 'Expected topBarContent.actions');
  const findToggle = (needle) =>
    elements(topBar.actions, (node) => typeof node.props?.['aria-label'] === 'string' && node.props['aria-label'].includes(needle))[0];

  const inboxBtnOpen = findToggle('Inbox');
  const profileBtnOpen = findToggle('โปรไฟล์');
  assert.ok(inboxBtnOpen, 'Expected left Inbox toggle button in topBarContent.actions');
  assert.ok(profileBtnOpen, 'Expected right Profile toggle button in topBarContent.actions');
  assert.match(inboxBtnOpen.props.className, /hidden md:inline-flex/);
  assert.match(profileBtnOpen.props.className, /hidden md:inline-flex/);
  assert.equal(inboxBtnOpen.props['aria-pressed'], true);
  assert.equal(profileBtnOpen.props['aria-pressed'], true);

  // Select room A so both composer and right ContactPanel render
  const roomBtn = elements(h.tree, (node) => node.type === 'button' && text(node).includes('Room A'))[0];
  assert.ok(roomBtn);
  roomBtn.props.onClick();
  await settle();
  h.render();

  const toolbar = elements(h.tree, (node) => node.props?.['data-testid'] === 'chat-composer-toolbar')[0];
  const inputRow = elements(h.tree, (node) => node.props?.['data-testid'] === 'chat-composer-input-row')[0];
  assert.ok(toolbar, 'Expected rendered chat-composer-toolbar');
  assert.ok(inputRow, 'Expected rendered chat-composer-input-row');
  assert.ok(!elements(toolbar, (node) => node.type === 'textarea').length, 'Toolbar must not contain textarea');
  assert.equal(elements(inputRow, (node) => node.type === 'textarea').length, 1);

  // Toggle Inbox closed while Profile stays open
  findToggle('Inbox').props.onClick();
  h.render();
  assert.equal(findToggle('Inbox').props['aria-pressed'], false);
  assert.equal(findToggle('โปรไฟล์').props['aria-pressed'], true);

  const inboxCard = elements(h.tree, (node) => typeof node.props?.className === 'string' && node.props.className.includes('md:w-80'))[0];
  assert.ok(inboxCard);
  assert.match(inboxCard.props.className, /\bmd:hidden\b/);

  const profileWrap = elements(h.tree, (node) => Array.isArray(node.props?.children)
    ? false
    : node.props?.children?.props && 'onConversationPatched' in node.props.children.props)[0];
  assert.ok(profileWrap);
  assert.match(profileWrap.props.className, /\bhidden md:flex\b/);

  // Toggle Profile closed too
  findToggle('โปรไฟล์').props.onClick();
  h.render();
  assert.equal(findToggle('โปรไฟล์').props['aria-pressed'], false);
  const profileWrapHidden = elements(h.tree, (node) => node.props?.children?.props && 'onConversationPatched' in node.props.children.props)[0];
  assert.equal(profileWrapHidden.props.className.trim(), 'flex-shrink-0 hidden');

  h.unmount();
});
