/**
 * What is sent to the worker, and when. One request is in flight at a time and only the newest of what is wanted waits,
 * so that a slider dragged fast does not leave the worker drawing what nobody is looking for any more. It is apart
 * from the worker itself so that this can be tested without one.
 */
import type { Settings } from '../core/settings';
import type { Look } from '../draw/engine';
import type { Question, Reply, Request } from './messages';

type Answer<T extends Reply['type']> = Extract<Reply, { type: T }>;

export interface Queue {
  /** A new scene. It goes with whatever view suits it when it is sent, and `told` is called once it is drawn. */
  show(settings: Settings, told: (shown: Answer<'shown'>) => void): void;
  /** The view has changed. */
  look(): void;
  /** A frame of a clip to show, which is let go of if a newer one comes before it is sent, or none, for the picture itself. */
  frame(image: ImageBitmap | undefined): void;
  /** The same of a clip among the pictures, by its number. It goes with the view, and one can wait of each. */
  footage(number: number, image: ImageBitmap): void;
  /** Asked once every scene wanted has been drawn, so that the answer is about the newest one. */
  ask<T extends Question['type']>(question: Extract<Question, { type: T }>): Promise<Answer<T>>;
  /** Resolves once nothing is wanted and nothing is awaited, but for more frames of a clip that goes on. */
  idle(): Promise<void>;
  reply(reply: Reply): void;
  /** Nothing more will be drawn: what waits is turned away. */
  fail(message: string): void;
}

interface Waiting {
  readonly done: (reply: Reply) => void;
  readonly refused: (error: Error) => void;
}

export function createQueue({
  send,
  view,
  later = queueMicrotask,
}: {
  send: (request: Request) => void;
  /** The view as it is now, read only as it is sent, after every change of the turn has been made. */
  view: () => Look;
  later?: (task: () => void) => void;
}): Queue {
  let scene: { settings: Settings; told: (shown: Answer<'shown'>) => void } | undefined;
  let looking = false;
  let frame: { image: ImageBitmap | undefined } | undefined;
  /** Whether the last thing sent was one. A clip that plays has another by then, and nothing else would have its turn. */
  let framed = false;
  let footage = new Map<number, ImageBitmap>();
  const questions: (Waiting & { question: Question })[] = [];
  const idlers: Waiting[] = [];
  let flight: (Waiting & { id: number }) | undefined;
  let numbered = 0;
  let pending = false;
  let broken: Error | undefined;

  const nothing = () => {};
  const letGo = () => {
    for (const image of footage.values()) image.close();
    footage.clear();
  };

  const next = () => {
    pending = false;
    if (broken || flight) return;
    const id = numbered + 1;
    const yields = framed && (questions.length > 0 || idlers.length > 0);
    framed = false;
    let request: Request;
    let waiting: Waiting;
    if (scene) {
      const { settings, told } = scene;
      scene = undefined;
      looking = false;
      // They were of what is gone.
      letGo();
      request = { id, type: 'show', settings, view: view() };
      waiting = { done: (reply) => told(reply as Answer<'shown'>), refused: nothing };
    } else if (frame && !yields) {
      framed = true;
      const { image } = frame;
      frame = undefined;
      looking = false;
      request = { id, type: 'frame', image, view: view() };
      waiting = { done: nothing, refused: nothing };
    } else if (looking) {
      looking = false;
      request = { id, type: 'look', view: view(), ...(footage.size && { frames: footage }) };
      footage = new Map();
      waiting = { done: nothing, refused: nothing };
    } else if (questions.length) {
      const { question, ...rest } = questions.shift()!;
      request = { id, ...question };
      waiting = rest;
    } else {
      idlers.splice(0).forEach(({ done }) => done(undefined as never));
      if (frame) soon();
      return;
    }
    numbered = id;
    flight = { id, ...waiting };
    send(request);
  };

  /** After the turn, so that all that is wanted in it goes together. */
  const soon = () => {
    if (pending || broken) return;
    pending = true;
    later(next);
  };

  return {
    show(settings, told) {
      scene = { settings, told };
      soon();
    },
    look() {
      looking = true;
      soon();
    },
    frame(image) {
      frame?.image?.close();
      frame = { image };
      if (broken) image?.close();
      soon();
    },
    footage(number, image) {
      footage.get(number)?.close();
      footage.set(number, image);
      if (broken) letGo();
      looking = true;
      soon();
    },
    ask<T extends Question['type']>(question: Extract<Question, { type: T }>) {
      return new Promise<Answer<T>>((resolve, refused) => {
        if (broken) return refused(broken);
        questions.push({ question, done: (reply) => resolve(reply as Answer<T>), refused });
        soon();
      });
    },
    idle() {
      return new Promise<void>((resolve, refused) => {
        if (broken) return refused(broken);
        idlers.push({ done: () => resolve(), refused });
        soon();
      });
    },
    reply(reply) {
      // A reply to anything but what is awaited is out of date.
      if (flight?.id !== reply.id) return;
      const { done } = flight;
      flight = undefined;
      done(reply);
      soon();
    },
    fail(message) {
      if (broken) return;
      broken = new Error(message);
      const turnedAway = [...(flight ? [flight] : []), ...questions.splice(0), ...idlers.splice(0)];
      flight = undefined;
      scene = undefined;
      frame?.image?.close();
      frame = undefined;
      letGo();
      turnedAway.forEach(({ refused }) => refused(broken!));
    },
  };
}
