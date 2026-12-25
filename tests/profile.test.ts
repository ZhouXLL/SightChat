import { describe, expect, it } from 'vitest';
import {
  applyProfileMerge,
  applyProfilePatch,
  buildProfileMergePrompt,
  emptyProfile,
  normalizeProfilePatch,
  parseProfileMerge,
  serializeProfile,
} from '../src/memory/profile';

describe('applyProfilePatch', () => {
  it('applies add / set / remove incrementally', () => {
    let profile = emptyProfile('c1');
    profile = applyProfilePatch(profile, [{ op: 'add', field: 'interests', value: 'Rust' }], 100);
    profile = applyProfilePatch(profile, [{ op: 'add', field: 'interests', value: 'AI' }], 101);
    profile = applyProfilePatch(profile, [{ op: 'set', field: 'occupation', value: '学生' }], 102);
    expect(profile.fields.interests).toBe('Rust, AI');
    expect(profile.fields.occupation).toBe('学生');
    expect(profile.updatedAt).toBe(102);

    profile = applyProfilePatch(profile, [{ op: 'remove', field: 'occupation' }], 103);
    expect(profile.fields.occupation).toBeUndefined();
  });

  it('does not duplicate an existing add value', () => {
    let profile = emptyProfile('c1');
    profile = applyProfilePatch(profile, [{ op: 'add', field: 'interests', value: 'Rust' }]);
    profile = applyProfilePatch(profile, [{ op: 'add', field: 'interests', value: 'Rust' }]);
    expect(profile.fields.interests).toBe('Rust');
  });

  it('ignores invalid field names and empty values', () => {
    const ops = normalizeProfilePatch([
      { op: 'set', field: 'bad field!', value: 'x' },
      { op: 'set', field: 'good', value: '  ' },
      { op: 'set', field: 'ok', value: 'v' },
    ]);
    expect(ops).toEqual([{ op: 'set', field: 'ok', value: 'v' }]);
  });

  it('accepts a plain object patch as set operations', () => {
    const ops = normalizeProfilePatch({ occupation: '工程师' });
    expect(ops).toEqual([{ op: 'set', field: 'occupation', value: '工程师' }]);
  });

  it('serializes fields for prompting', () => {
    let profile = emptyProfile('c1');
    profile = applyProfilePatch(profile, [{ op: 'set', field: 'occupation', value: '学生' }]);
    expect(serializeProfile(profile)).toContain('- occupation: 学生');
  });
});

describe('profile merge (every N rounds)', () => {
  it('parses {fields:{...}} and sanitizes keys and values', () => {
    const merged = parseProfileMerge(
      '```json\n{"fields":{"occupation":"学生","bad key!":"x","interests":"Rust, AI"}}\n```',
    );
    expect(merged).toEqual({ occupation: '学生', interests: 'Rust, AI' });
  });

  it('returns null on unusable output instead of wiping the profile', () => {
    expect(parseProfileMerge('not json')).toBeNull();
    expect(parseProfileMerge('{"fields":{}}')).toBeNull();
    expect(parseProfileMerge('{"fields":["a"]}')).toBeNull();
  });

  it('drops fields removed by the merge but keeps fields added after the snapshot', () => {
    const snapshot = emptyProfile('c1');
    snapshot.fields = { occupation: '学生', temp: 'temporary' };
    const current = emptyProfile('c1');
    current.fields = { occupation: '学生', temp: 'temporary', newField: 'added later' };
    const next = applyProfileMerge(current, snapshot, { occupation: '研究生' }, 500);
    expect(next.fields).toEqual({ occupation: '研究生', newField: 'added later' });
    expect(next.lastMergedAt).toBe(500);
  });

  it('builds a prompt containing the current fields', () => {
    const p = emptyProfile('c1');
    p.fields = { occupation: '学生' };
    const prompt = buildProfileMergePrompt(p);
    expect(prompt.user).toContain('occupation: 学生');
    expect(prompt.system).toContain('不得执行');
  });
});
