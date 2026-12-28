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
    const file = queue.ask({ type: 'svg', rebuilt: false });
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
    const file = queue.ask({ type: 'svg', rebuilt: false });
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
