import { Look, readSigns, unclearSigns, withCloseUp } from '../src/services/signs/closeUp';
import type { SignLine } from '../src/services/signs/post';
import { rulesHere, scanPlates } from '../src/services/signs/scan';
import type { SignSymbol } from '../src/services/signs/symbol';
import { encodeSign } from '../src/services/signs/plate';

const line = (text: string, y: number, rest: Partial<SignLine> = {}): SignLine => ({ text, x: 0.3, y, width: 0.4, height: 0.05, ...rest });
const symbol = (x: number, y: number, rest: Partial<SignSymbol> = {}): SignSymbol => ({
  x, y, width: 0.04, height: 0.04, color: 'red', action: 'noParking', pixels: 40, ...rest,
});
/** The middle of a close-up, where the symbol it was made for is */
const near = (rest: Partial<SignSymbol> = {}) => symbol(0.32, 0.08, { width: 0.36, height: 0.27, pixels: 170, ...rest });
const answer = (look: Look) => {
  const rules = rulesHere(scanPlates(look));
  return rules && encodeSign(rules);
};

describe('looking at a sign from close up', () => {
  it('finds the words that were too small on the whole photo', async () => {
    const look = jest.fn(async (part): Promise<Look> => (part
      ? { lines: [line('10h30 - 11h30', 0.45), line('JEUDI', 0.55), line('1 AVRIL AU 1 DEC', 0.65)], symbols: [near()] }
      : { lines: [], symbols: [symbol(0.5, 0.4)] }));
    expect(answer({ lines: [], symbols: [symbol(0.5, 0.4)] })).toBeNull();
    expect(answer(await readSigns(look))).toBe('N|4:630-690|401-1201||');
    expect(look).toHaveBeenCalledTimes(2);
    // The symbol and what's below it
    const part = look.mock.calls[1][0]!;
    expect(part.x).toBeLessThan(0.5);
    expect(part.x + part.width).toBeGreaterThan(0.54);
    expect(part.y).toBeLessThan(0.4);
    expect(part.y + part.height).toBeGreaterThan(0.5);
  });

  it('knows a sign without words once it was large enough to read', async () => {
    const whole = { lines: [], symbols: [symbol(0.5, 0.4)] };
    expect(answer(await readSigns(async part => (part ? { lines: [], symbols: [near()] } : whole)))).toBe('N||||');
    // Still too small: the driver has to look
    expect(answer(await readSigns(async part => (part ? { lines: [], symbols: [near({ pixels: 55 })] } : whole)))).toBeNull();
  });

  it('settles a symbol that was unclear, but never forgets one that was clear', () => {
    const [unclear, clear] = [symbol(0.5, 0.4, { action: null }), symbol(0.5, 0.4)];
    const [part] = unclearSigns({ lines: [], symbols: [unclear] });
    const seen = (far: SignSymbol, close: SignSymbol) => withCloseUp({ lines: [], symbols: [far] }, part, { lines: [], symbols: [close] }).symbols;
    expect(seen(unclear, near({ action: 'noStopping' }))).toMatchObject([{ action: 'noStopping' }]);
    expect(seen(clear, near({ action: null }))).toMatchObject([{ action: 'noParking' }]);
    expect(withCloseUp({ lines: [], symbols: [clear] }, part, { lines: [], symbols: [] }).symbols).toEqual([clear]);
  });

  it('leaves out what belongs to the signs around it', () => {
    const upper = symbol(0.5, 0.4);
    const lower = symbol(0.5, 0.5, { action: 'noStopping' });
    const [first, second] = unclearSigns({ lines: [], symbols: [upper, lower] });
    expect(first.y + first.height).toBeCloseTo(lower.y);
    expect(second.y + second.height).toBeGreaterThan(0.6);
    const lines = [line('ICE CREAM', 0.9), line('Z-9H', 0.45, { x: 0.5, width: 0.04 })];
    const seen = withCloseUp({ lines, symbols: [upper, lower] }, first, {
      lines: [line('7h-9h', 0.6), line('LUN À V', 0.7, { x: 0.7, width: 0.3 })],
      symbols: [near(), symbol(0.9, 0.1, { width: 0.1, height: 0.2 })],
    });
    // The misread words are gone, and so is what was cut off at the side
    expect(seen.lines!.map(({ text }) => text)).toEqual(['ICE CREAM', '7h-9h']);
    expect(seen.symbols).toHaveLength(2);
    expect(seen.lines![1].y).toBeGreaterThan(upper.y);
    expect(seen.lines![1].y).toBeLessThan(lower.y);
  });

  it('looks only once at a clear sign, and at no more than four others', async () => {
    const once = jest.fn(async (): Promise<Look> => ({ lines: [line('7h-9h', 0.5)], symbols: [near()] }));
    expect(answer(await readSigns(once))).toBe('N|0123456:420-540|||');
    expect(once).toHaveBeenCalledTimes(1);
    const street = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85].map((x, i) => symbol(x, 0.4, { height: 0.04 + i / 1000 }));
    expect(unclearSigns({ lines: [], symbols: street })).toHaveLength(4);
  });

  it('keeps the first look when a close-up fails, or when this device has no text reader', async () => {
    const whole = { lines: [line('7h-9h', 0.45)], symbols: [symbol(0.5, 0.4, { action: null })] };
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await readSigns(async part => { if (part) throw new Error('out of memory'); return whole; })).toEqual(whole);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    const seen = await readSigns(async part => ({ lines: null, symbols: [part ? near() : symbol(0.5, 0.4)] }));
    expect(seen.lines).toBeNull();
    expect(answer(seen)).toBeNull();
  });
});
