import { test } from 'node:test';
import assert from 'node:assert/strict';
import { page } from '../server.js';

test('the page says so when there is nothing to do', () => {
  assert.match(page([]), /Nothing to do\./);
});

test('the page lists todos, striking out the done ones, escaped', () => {
  const html = page([{ title: 'a <b>', done: true }]);
  assert.match(html, /<li class="done">a &#60;b&#62;</);
});
