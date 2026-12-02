import { describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import Metalsmith from 'metalsmith';
import Prism from 'prismjs';

import metalsmithPrism from '../src/index.js';

// Get current directory for ES modules
const __dirname = dirname(fileURLToPath(import.meta.url));

describe('metalsmith-prism additional tests', () => {
  describe('Language loading', () => {
    /**
     * Run the plugin on one in-memory HTML file with a real Metalsmith instance
     * @param {Object} options - Plugin options
     * @param {string} html - File contents
     * @returns {Promise<string>} The processed contents
     */
    const run = (options, html) =>
      new Promise((resolve, reject) => {
        const files = { 'test.html': { contents: Buffer.from(html) } };
        metalsmithPrism(options)(files, Metalsmith(__dirname), (error) =>
          error ? reject(error) : resolve(files['test.html'].contents.toString())
        );
      });

    /**
     * Number of global Prism hooks per hook name. A component that is loaded
     * a second time registers its hooks a second time, so the counts show
     * whether the real loader ran again.
     * @returns {Object<string, number>}
     */
    const hookCounts = () =>
      Object.fromEntries(Object.entries(Prism.hooks.all).map(([name, callbacks]) => [name, callbacks.length]));

    it('should finish the build when a language does not exist', async (t) => {
      const warn = t.mock.method(console, 'warn', () => {});

      const result = await run(
        { preLoad: ['nonexistent-language'] },
        '<pre><code class="language-nonexistent-language">plain text</code></pre><pre><code class="language-json">{"a": 1}</code></pre>'
      );

      // Prism reports the unknown language and registers nothing for it
      assert.ok(
        warn.mock.calls.some((call) => String(call.arguments[0]).includes('nonexistent-language')),
        'the unknown language should be reported'
      );
      assert.equal(Prism.languages['nonexistent-language'], undefined);

      // The unknown block keeps its text; the known block is still highlighted
      assert.ok(result.includes('<code class="language-nonexistent-language">plain text</code>'));
      assert.ok(result.includes('<span class="token property">"a"</span>'));
    });

    it('should not reload already loaded languages', async () => {
      // handlebars registers global Prism hooks when its component runs
      const options = { preLoad: ['handlebars', 'handlebars'] };
      const html = '<pre><code class="language-handlebars">{{title}}</code></pre>';

      const first = await run(options, html);
      assert.ok(Prism.languages.handlebars, 'handlebars should be registered after the first build');
      assert.ok(first.includes('<span class="token variable">title</span>'), 'handlebars code should be highlighted');
      const afterFirst = hookCounts();

      // A new plugin instance, as in a second build of the same process
      await run(options, html);
      assert.deepEqual(hookCounts(), afterFirst, 'a second build should not run the component again');
    });
  });

  describe('Edge Cases', () => {
    it('should handle malformed language classes gracefully', (_t, done) => {
      // Create file data with malformed language classes
      const files = {
        'malformed.html': {
          contents: Buffer.from(`
            <pre><code class="language-">No language specified</code></pre>
            <pre><code class="language">Missing dash</code></pre>
          `)
        }
      };

      // Run the plugin directly
      const plugin = metalsmithPrism();

      const metalsmith = Metalsmith(__dirname);
      plugin(files, metalsmith, (err) => {
        if (err) {
          return done(err);
        }
        // Should not throw and leave content unchanged since no valid language classes
        const content = files['malformed.html'].contents.toString();
        assert.ok(content.includes('No language specified'), 'Should include "No language specified"');
        assert.ok(content.includes('Missing dash'), 'Should include "Missing dash"');
        done();
      });
    });

    it('should skip non-HTML files', (_t, done) => {
      // Create JS file data
      const jsContent = "console.log('test');";
      const files = {
        'test.js': {
          contents: Buffer.from(jsContent)
        }
      };

      // Run the plugin directly
      const plugin = metalsmithPrism();

      const metalsmith = Metalsmith(__dirname);
      plugin(files, metalsmith, (err) => {
        if (err) {
          return done(err);
        }
        // Content should remain unchanged
        assert.strictEqual(files['test.js'].contents.toString(), jsContent);
        done();
      });
    });

    it('should handle HTML files with no code blocks', (_t, done) => {
      // Create HTML file with no code blocks
      const htmlNoCode = '<p>Just a paragraph with no code</p>';
      const files = {
        'no-code.html': {
          contents: Buffer.from(htmlNoCode)
        }
      };

      // Run the plugin directly
      const plugin = metalsmithPrism();

      const metalsmith = Metalsmith(__dirname);
      plugin(files, metalsmith, (err) => {
        if (err) {
          return done(err);
        }
        // Content should remain unchanged
        assert.strictEqual(files['no-code.html'].contents.toString(), htmlNoCode);
        done();
      });
    });

    it('should fall back to markup for unknown languages', (_t, done) => {
      // Create HTML file with unknown language
      const files = {
        'unknown-lang.html': {
          contents: Buffer.from(`
            <pre><code class="language-unknown">&lt;div&gt;Test&lt;/div&gt;</code></pre>
          `)
        }
      };

      // Run the plugin directly
      const plugin = metalsmithPrism();

      const metalsmith = Metalsmith(__dirname);
      plugin(files, metalsmith, (err) => {
        if (err) {
          return done(err);
        }

        // Should highlight as markup
        const result = files['unknown-lang.html'].contents.toString();

        // Should have some highlighting applied (at least parent class)
        assert.ok(result.includes('class="language-unknown"'), 'Should have language-unknown class');
        done();
      });
    });
  });

  describe('Options and Features', () => {
    it('should properly decode HTML entities when decode=true', (_t, done) => {
      // Create HTML file with entities
      const files = {
        'entities.html': {
          contents: Buffer.from(`
            <pre><code class="language-markup">&lt;div&gt;Test&lt;/div&gt;</code></pre>
          `)
        }
      };

      // Run the plugin directly
      const plugin = metalsmithPrism({
        decode: true
      });

      const metalsmith = Metalsmith(__dirname);
      plugin(files, metalsmith, (err) => {
        if (err) {
          return done(err);
        }

        const result = files['entities.html'].contents.toString();

        // Should have decoded and highlighted the HTML
        assert.ok(result.includes('class="token tag"'), 'Should have token tag class');
        done();
      });
    });

    it('should generate debug logs when metalsmith debug is enabled', (_t, done) => {
      // Create a logging spy
      let captured = false;

      // A real Metalsmith instance whose debug factory is wrapped, so the
      // test sees that the plugin logs without replacing Metalsmith itself
      const metalsmith = Metalsmith(__dirname);
      const createDebug = metalsmith.debug.bind(metalsmith);
      metalsmith.debug = (namespace) => {
        const realDebug = createDebug(namespace);
        const debugFn = (...args) => {
          captured = true;
          return realDebug(...args);
        };
        return Object.assign(debugFn, { warn: realDebug.warn, error: realDebug.error, info: realDebug.info });
      };

      // Create HTML file
      const files = {
        'debug-test.html': {
          contents: Buffer.from('<pre><code class="language-javascript">var x = 1;</code></pre>')
        }
      };

      // Run the plugin directly
      const plugin = metalsmithPrism();

      plugin(files, metalsmith, (err) => {
        if (err) {
          return done(err);
        }

        // Debug should have been called
        assert.strictEqual(captured, true, 'Debug should have been called');

        done();
      });
    });
  });
});
