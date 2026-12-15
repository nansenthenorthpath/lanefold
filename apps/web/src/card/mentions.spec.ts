import { activeMention, filterMembers, fromWire, insertMention, splitBody, toWire } from './mentions';

const olena = { userId: '4e1fb5ac-6a7f-4a4d-9a9e-0c6c53c5a7f1', name: 'Олена Шевченко' };
const emma = { userId: '0b2d3c1a-1111-4222-8333-444455556666', name: 'Emma Walker' };

describe('mentions', () => {
  it('turns picked names into tokens and back', () => {
    const wire = toWire('Hi @Олена Шевченко, meet @Emma Walker!', [olena, emma]);
    expect(wire).toBe(`Hi <@${olena.userId}>, meet <@${emma.userId}>!`);
    expect(fromWire(wire, [olena, emma])).toEqual({
      text: 'Hi @Олена Шевченко, meet @Emma Walker!',
      picked: [olena, emma],
    });
  });

  it('leaves an @name that was typed but not picked as plain text', () => {
    expect(toWire('ping @Emma', [olena])).toBe('ping @Emma');
  });

  it('does not rewrite a longer name that starts with a picked one', () => {
    expect(toWire('@Emma Walkerson', [emma])).toBe('@Emma Walkerson');
  });

  it('splits a body into text and mentions', () => {
    expect(splitBody(`a <@${olena.userId}> b`)).toEqual([
      { type: 'text', value: 'a ' },
      { type: 'mention', userId: olena.userId },
      { type: 'text', value: ' b' },
    ]);
  });

  it('shows an unknown person as a question mark', () => {
    expect(fromWire(`<@${olena.userId}>`, [emma]).text).toBe('@?');
  });
});

describe('autocomplete', () => {
  it('detects an open mention at the caret', () => {
    expect(activeMention('Hello @Em', 9)).toEqual({ start: 6, query: 'Em' });
    expect(activeMention('@', 1)).toEqual({ start: 0, query: '' });
    expect(activeMention('mail me@example', 15)).toBeNull();
    expect(activeMention('done @Emma and more', 19)).toBeNull();
  });

  it('matches the start of any word of the name, case-insensitively', () => {
    const members = [olena, emma];
    expect(filterMembers(members, 'wal')).toEqual([emma]);
    expect(filterMembers(members, 'ШЕВ')).toEqual([olena]);
    expect(filterMembers(members, '')).toEqual(members);
    expect(filterMembers(members, 'zzz')).toEqual([]);
  });

  it('inserts the chosen name and moves the caret after it', () => {
    expect(insertMention('Hi @Em please', 3, 6, emma)).toEqual({ text: 'Hi @Emma Walker  please', caret: 16 });
  });
});
