/** Which camera the controls are for, and what each picture is given to do, as they are chosen between. */
import { describe, expect, it } from 'vitest';
import { createCameras, MOST_FRAMINGS, MOST_MORE } from '../src/page/cameras';

const middle = { x: 0.5, y: 0.5 };
const spot = { x: 0.2, y: 0.8 };
const many = (cameras: ReturnType<typeof createCameras>) =>
  cameras.shots!.map((shot) => (shot.how === 'framings' ? shot.framings.length : 0));

describe('the cameras of several pictures', () => {
  it('go with their own pictures, however those are ordered, and none is made of all that are still', () => {
    const cameras = createCameras();
    cameras.list([0, 1, 2], 1);
    expect(cameras.shots).toBeUndefined();
    cameras.choose('drift');
    cameras.aim({ spot });
    cameras.list([0, 2, 1], 1);
    expect(cameras.now.how).toBe('still');
    expect(cameras.shots!.map(({ how }) => how)).toEqual(['still', 'still', 'drift']);
    cameras.list([0, 2], 1);
    expect(cameras.shots).toBeUndefined();
  });

  it('begin as the one before does, about the middle', () => {
    const cameras = createCameras();
    cameras.choose('in');
    cameras.aim({ close: 6, spot });
    cameras.list([0, 1], 1);
    expect(cameras.shots).toEqual([{ how: 'in', close: 6, spot }, { how: 'in', close: 6, spot: middle }]); // prettier-ignore
  });

  it('have one place for rings to go out from while they are still, whichever is on show', () => {
    const cameras = createCameras();
    cameras.choose('in');
    cameras.aim({ spot });
    cameras.choose('still');
    cameras.list([0, 1], 1);
    expect(cameras.whole).toEqual({ how: 'still', close: 4, spot });
    cameras.over(true);
    cameras.choose('back');
    expect(cameras.whole).toEqual({ how: 'back', close: 4, spot: middle });
  });
});

describe('the camera of the tiles', () => {
  it('is taken from the picture on show, and given back to it only if it was changed', () => {
    const cameras = createCameras();
    cameras.list([0, 1], 0);
    cameras.choose('back');
    cameras.aim({ close: 3, spot });
    cameras.over(true);
    expect(cameras.now).toMatchObject({ how: 'back', close: 3, spot });
    expect(cameras.shots).toBeUndefined();
    cameras.list([0, 1], 1);
    cameras.over(false);
    expect(cameras.now.how).toBe('still');
    cameras.over(true);
    cameras.choose('drift');
    cameras.over(false);
    expect(cameras.shots!.map(({ how }) => how)).toEqual(['back', 'drift']);
  });

  it('goes close to the framing that is chosen, and leaves the framings as they are', () => {
    const cameras = createCameras();
    cameras.choose('framings');
    cameras.pick(0);
    cameras.over(true);
    // The whole is no close-up.
    expect(cameras.now).toMatchObject({ how: 'in', close: 1.5, spot: middle });
    cameras.aim({ close: 7 });
    cameras.over(false);
    expect(cameras.now.how).toBe('framings');
    expect(many(cameras)).toEqual([2]);
  });
});

describe('framings', () => {
  it('are kept while another camera is tried, with what that is close to', () => {
    const cameras = createCameras();
    cameras.aim({ close: 5, spot });
    cameras.choose('framings');
    expect(cameras.shots).toEqual([{ how: 'framings', framings: [{ close: 1, spot: middle }, { close: 5, spot }] }]); // prettier-ignore
    cameras.aim({ close: 2 });
    cameras.choose('in');
    expect(cameras.aimed).toEqual({ close: 5, spot });
    cameras.choose('framings');
    expect(cameras.aimed).toEqual({ close: 2, spot });
  });

  it('are no more than there is room for, in one picture and in all', () => {
    const cameras = createCameras();
    cameras.choose('framings');
    while (cameras.room) cameras.add();
    expect(many(cameras)).toEqual([MOST_FRAMINGS]);
    for (const next of [1, 2, 3]) {
      cameras.list([0, 1, 2, 3].slice(0, next + 1), next);
      while (cameras.room) cameras.add();
    }
    expect(many(cameras)).toEqual([5, 5, 5, 1]);
    // Set aside and come back to, they do not go past it.
    cameras.list([0, 1, 2, 3], 0);
    cameras.choose('still');
    cameras.list([0, 1, 2, 3], 3);
    while (cameras.room) cameras.add();
    cameras.list([0, 1, 2, 3], 0);
    cameras.choose('framings');
    expect(many(cameras)).toEqual([1, 5, 5, 5]);
    expect(many(cameras).reduce((sum, all) => sum + all - 1, 0)).toBe(MOST_MORE);
    // One that is taken away makes room.
    cameras.list([0, 1, 2], 0);
    expect(cameras.room).toBe(true);
  });

  it('choose the next as one is taken away, and go back to the middle for another picture', () => {
    const cameras = createCameras();
    cameras.choose('framings');
    cameras.add();
    cameras.aim({ close: 8, spot });
    cameras.pick(1);
    cameras.remove();
    expect(cameras.aimed).toEqual({ close: 8, spot });
    cameras.remove();
    expect(cameras.now.chosen).toBe(0);
    cameras.aim({ spot });
    cameras.centre();
    expect(cameras.aimed).toEqual({ close: 1, spot: middle });
  });
});
