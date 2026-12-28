import { describe, expect, it } from 'vitest';
import { decorateTimestamps } from '../src/shared/markdown';

describe('decorateTimestamps', () => {
  it('turns timestamp text into seek buttons', () => {
    const html = decorateTimestamps('<p>开场 <code>[00:12]</code> 与 [01:30] 和 [1:02:03]</p>', 2);
    expect(html).toContain('data-act="seek"');
    expect(html).toContain('data-time="90"');
    expect(html).toContain('data-time="3723"');
    expect(html).toContain('data-vindex="2"');
    expect(html).toContain('<code>[00:12]</code>');
  });

  it('leaves invalid timestamps and attributes untouched', () => {
    const html = '<a title="[00:42]">[00:99] [abc]</a>';
    expect(decorateTimestamps(html, 0)).toBe(html);
  });
});
