const test = require('node:test');
const assert = require('node:assert/strict');
const ejs = require('ejs');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function element() {
  const listeners = {};
  const classes = new Set();
  return {
    listeners,
    classList: {
      add: value => classes.add(value),
      remove: value => classes.delete(value),
      contains: value => classes.has(value),
    },
    dataset: {},
    addEventListener: (name, callback) => { listeners[name] = callback; },
    setAttribute(name, value) { this[name] = value; },
    focus() { this.focused = true; },
    querySelectorAll: () => [],
  };
}

test('mobile Arki menu opens and closes by button, overlay and Escape', async () => {
  const html = await ejs.renderFile(path.join(__dirname, '../web/views/sidebar.ejs'), {
    role: 'admin', path: '/', discordUser: null, botUser: null,
  });
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.ok(scripts.length >= 2, 'sidebar scripts should be rendered');
  const menuScript = scripts.at(-1)[1];
  const menuButton = element(), closeButton = element(), sidebar = element(), overlay = element();
  const search = element(), nav = element();
  const elements = {
    mobileMenuButton: menuButton, sidebarCloseButton: closeButton,
    dashboardSidebar: sidebar, sidebarOverlay: overlay, navSearch: search,
    navSearchEmpty: element(),
  };
  const documentListeners = {};
  const document = {
    getElementById: id => elements[id] || null,
    querySelector: selector => selector === '.sidebar-nav' ? nav : null,
    addEventListener: (name, callback) => { documentListeners[name] = callback; },
  };
  vm.runInNewContext(menuScript, { document, Array });

  menuButton.listeners.click();
  assert.equal(sidebar.classList.contains('open'), true);
  assert.equal(overlay.classList.contains('show'), true);
  assert.equal(menuButton['aria-expanded'], 'true');

  overlay.listeners.click();
  assert.equal(sidebar.classList.contains('open'), false);
  assert.equal(menuButton['aria-expanded'], 'false');

  menuButton.listeners.click();
  closeButton.listeners.click();
  assert.equal(sidebar.classList.contains('open'), false);

  menuButton.listeners.click();
  documentListeners.keydown({ key: 'Escape' });
  assert.equal(sidebar.classList.contains('open'), false);
  assert.equal(menuButton.focused, true);
});

test('mobile menu buttons cannot submit forms and use no inline click handlers', async () => {
  const html = await ejs.renderFile(path.join(__dirname, '../web/views/sidebar.ejs'), {
    role: 'admin', path: '/', discordUser: null, botUser: null,
  });
  assert.match(html, /<button type="button" class="mobile-menu-btn"/);
  assert.match(html, /<button type="button" class="sidebar-close"/);
  assert.doesNotMatch(html, /onclick=/);
});
