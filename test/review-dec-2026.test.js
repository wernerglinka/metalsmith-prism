import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import Metalsmith from 'metalsmith';
import Prism from 'prismjs';
import metalsmithPrism from '../src/index.js';

/**
 * Run the plugin on one in-memory HTML file with a real Metalsmith instance
 * @param {string} html - The file's contents
 * @param {Object} [options] - Plugin options
 * @returns {Promise<string>} The processed contents
 */
const highlight = (html, options) =>
  new Promise((resolve, reject) => {
    const files = { 'page.html': { contents: Buffer.from(html) } };
    metalsmithPrism(options)(files, Metalsmith(import.meta.dirname), (error) =>
      error ? reject(error) : resolve(files['page.html'].contents.toString())
    );
  });

describe('December 2026 review', () => {
  it('reads the language from the language-* class alone when other classes follow', async () => {
    const result = await highlight('<pre><code class="language-javascript highlight">const x = 1;</code></pre>');

    assert.ok(result.includes('<span class="token keyword">const</span>'));
  });

  it('reads the language when another class comes first', async () => {
    const result = await highlight('<pre><code class="hljs language-css">a { color: red; }</code></pre>');

    assert.ok(result.includes('class="token property"'));
  });

  it('does not treat a class that merely contains "language-" as a language', async () => {
    const html = '<pre><code class="nolanguage-javascript">const x = 1;</code></pre>';
    const result = await highlight(html);

    assert.equal(result, html);
  });

  it('accepts an upper-case language name', async () => {
    const result = await highlight('<pre><code class="language-CSS">a { color: red; }</code></pre>');

    assert.ok(result.includes('class="token property"'));
  });

  it('adds one line-number row per line', async () => {
    const result = await highlight('<pre><code class="language-javascript">let a;\nlet b;\nlet c;\n</code></pre>', {
      lineNumbers: true
    });

    assert.equal(result.match(/<span><\/span>/g).length, 3);
    assert.ok(result.includes('<pre class="language-javascript line-numbers">'));
  });

  it('gives inline code no line numbers', async () => {
    const result = await highlight('<p>Use <code class="language-javascript">let a;</code> here.</p>', {
      lineNumbers: true
    });

    assert.ok(result.includes('<span class="token keyword">let</span>'));
    assert.equal(result.includes('line-numbers'), false);
  });

  it('registers no global Prism hook', async () => {
    const before = (Prism.hooks.all['after-tokenize'] || []).length;
    await highlight('<pre><code class="language-javascript">let a;</code></pre>', { lineNumbers: true });
    await highlight('<pre><code class="language-javascript">let a;</code></pre>', { lineNumbers: true });

    assert.equal((Prism.hooks.all['after-tokenize'] || []).length, before);
  });
});
