/** What is sent to the worker and when. The worker here is a list that the test answers from. */
import { describe, expect, it } from 'vitest';
import { DEFAULTS } from '../src/core/settings';
import { createQueue } from '../src/page/queue';
import type { Reply, Request } from '../src/page/messages';

function setUp() {
  const sent: Request[] = [];
  const waiting: (() => void)[] = [];
  let zoom = 1;
  const queue = createQueue({
    send: (request) => sent.push(request),
    view: () => ({ width: 10, height: 10, scale: zoom, x: 0, y: 0 }),
    later: (task) => waiting.push(task),
  });
  const turn = () => waiting.splice(0).forEach((task) => task());
  const answer = (reply: Partial<Reply> & { type: Reply['type'] }, id = sent.at(-1)!.id) => {
    queue.reply({ id, ...reply } as Reply);
    turn();
  };
  return { queue, sent, turn, answer, zoom: (to: number) => (zoom = to) };
}

const settings = (seed: number) => ({ ...DEFAULTS, seed });

describe('the queue', () => {
  it('sends a new scene and the view that suits it in one message, however they were asked for', () => {
    const { queue, sent, turn, zoom } = setUp();
    queue.look();
    queue.show(settings(1), () => {});
    // The zoom changes after the scene was asked for, but before anything is sent.
    zoom(3);
    queue.look();
    turn();
    expect(sent).toEqual([expect.objectContaining({ type: 'show', view: expect.objectContaining({ scale: 3 }) as unknown })]); // prettier-ignore
  });

  it('has one request in flight, and only the latest waiting', () => {
    const { queue, sent, turn, answer } = setUp();
    const told: number[] = [];
    queue.show(settings(1), () => told.push(1));
    turn();
    for (const seed of [2, 3, 4]) {
      queue.show(settings(seed), () => told.push(seed));
      turn();
    }
    expect(sent).toHaveLength(1);
    answer({ type: 'shown', tiles: 1 });
    expect(sent).toHaveLength(2);
    expect(sent[1]).toMatchObject({ type: 'show', settings: { seed: 4 } });
    answer({ type: 'shown', tiles: 1 });
    expect(sent).toHaveLength(2);
    expect(told).toEqual([1, 4]);
  });

  it('keeps a scene that is waiting when only the view changes after it', () => {
    const { queue, sent, turn, answer } = setUp();
    queue.look();
    turn();
    queue.show(settings(2), () => {});
    queue.look();
    turn();
    answer({ type: 'looked' });
    expect(sent.map(({ type }) => type)).toEqual(['look', 'show']);
  });

  it('drops a reply that is not to what is in flight', () => {
    const { queue, sent, turn, answer } = setUp();
    let told = 0;
    queue.show(settings(1), () => told++);
    turn();
    answer({ type: 'shown', tiles: 1 }, sent[0]!.id - 1);
    expect(told).toBe(0);
    queue.show(settings(2), () => {});
    turn();
    expect(sent).toHaveLength(1);
  });

  it('asks for the file only once the newest settings have been shown', async () => {
    const { queue, sent, turn, answer } = setUp();
    queue.show(settings(1), () => {});
    turn();
    const file = queue.ask({ type: 'svg', picture: 0 });
    queue.show(settings(2), () => {});
    turn();
    answer({ type: 'shown', tiles: 1 });
    expect(sent.at(-1)!.type).toBe('show');
    answer({ type: 'shown', tiles: 1 });
    expect(sent.at(-1)!.type).toBe('svg');
    answer({ type: 'svg', svg: '<svg/>', shape: 'hex' });
    await expect(file).resolves.toMatchObject({ svg: '<svg/>' });
  });

  it('is idle only once all that was asked for has been answered', async () => {
    const { queue, turn, answer } = setUp();
    let idle = false;
    queue.show(settings(1), () => {});
    void queue.idle().then(() => (idle = true));
    await Promise.resolve();
    expect(idle).toBe(false);
    turn();
    await Promise.resolve();
    expect(idle).toBe(false);
    answer({ type: 'shown', tiles: 1 });
    await Promise.resolve();
    expect(idle).toBe(true);
  });

  it('turns away all that is waiting once it has failed, and sends no more', async () => {
    const { queue, sent, turn } = setUp();
    queue.show(settings(1), () => {});
    turn();
    const file = queue.ask({ type: 'svg', picture: 0 });
    const idle = queue.idle();
    queue.fail('broken');
    await expect(file).rejects.toThrow('broken');
    await expect(idle).rejects.toThrow('broken');
    await expect(queue.idle()).rejects.toThrow('broken');
    queue.show(settings(2), () => {});
    turn();
    expect(sent).toHaveLength(1);
  });
});

describe('the frames of a clip', () => {
  const image = () => {
    const made = { closed: false, close: () => (made.closed = true) };
    return made as typeof made & ImageBitmap;
  };

  it('are sent one at a time, only the newest waiting and the rest let go of', () => {
    const { queue, sent, turn, answer } = setUp();
    const [first, second, third] = [image(), image(), image()];
    queue.frame(first);
    turn();
    queue.frame(second);
    queue.frame(third);
    turn();
    expect(sent).toEqual([expect.objectContaining({ type: 'frame', image: first })]);
    answer({ type: 'looked' });
    expect(sent.at(-1)).toMatchObject({ type: 'frame', image: third });
    expect([first, second, third].map(({ closed }) => closed)).toEqual([false, true, false]);
  });

  it('give way to none, and come after a scene that waits with them', () => {
    const { queue, sent, turn, answer } = setUp();
    const late = image();
    queue.frame(late);
    queue.show(settings(1), () => {});
    queue.frame(undefined);
    turn();
    expect(late.closed).toBe(true);
    answer({ type: 'shown', tiles: 1 });
    expect(sent.map(({ type }) => type)).toEqual(['show', 'frame']);
    expect(sent[1]).toMatchObject({ image: undefined });
  });

  it('leave a turn for whatever else is asked, however fast they come', async () => {
    const { queue, sent, turn, answer } = setUp();
    let idle = false;
    queue.frame(image());
    void queue.ask({ type: 'pixels', scale: 1 });
    void queue.idle().then(() => (idle = true));
    turn();
    for (let i = 0; i < 6; i++) {
      queue.frame(image());
      answer({ type: 'looked' });
    }
    await Promise.resolve();
    expect(sent.slice(0, 3).map(({ type }) => type)).toEqual(['frame', 'pixels', 'frame']);
    expect(idle).toBe(true);
    expect(sent.length).toBeGreaterThan(4);
  });

  it('are let go of where nothing more will be drawn', () => {
    const { queue } = setUp();
    const [waits, late] = [image(), image()];
    queue.frame(waits);
    queue.fail('Broken.');
    queue.frame(late);
    expect([waits.closed, late.closed]).toEqual([true, true]);
  });

  it('go with the view where they are among pictures, the newest of each', () => {
    const { queue, sent, turn, answer } = setUp();
    const [first, old, fresh, other] = [image(), image(), image(), image()];
    queue.footage(0, first);
    turn();
    expect(sent.at(-1)).toMatchObject({ type: 'look', frames: new Map([[0, first]]) });
    queue.footage(0, old);
    queue.footage(3, other);
    queue.footage(0, fresh);
    queue.look();
    turn();
    answer({ type: 'looked' });
    expect(sent.at(-1)).toMatchObject({ type: 'look', frames: new Map([[0, fresh], [3, other]]) }); // prettier-ignore
    expect([first, old, fresh, other].map(({ closed }) => closed)).toEqual([false, true, false, false]);
    queue.look();
    answer({ type: 'looked' });
    expect(sent).toHaveLength(3);
    expect(sent.at(-1)).not.toHaveProperty('frames');
  });

  it('are let go of among pictures too, for a new scene and once nothing is drawn', () => {
    const { queue, sent, turn } = setUp();
    const [gone, late] = [image(), image()];
    queue.footage(1, gone);
    queue.show(settings(1), () => {});
    turn();
    expect(sent.map(({ type }) => type)).toEqual(['show']);
    expect(gone.closed).toBe(true);
    queue.fail('broken');
    queue.footage(1, late);
    expect(late.closed).toBe(true);
  });
});
