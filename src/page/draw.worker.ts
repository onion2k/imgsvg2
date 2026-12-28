/** The worker the preview is drawn in. What it does with its messages is in handle.ts. */
import { createHandler } from './handle';
import type { FromWorker, ToWorker } from './messages';

// The types here are the page's, which know nothing of a worker's own scope.
const scope = self as unknown as {
  onmessage: (event: MessageEvent<ToWorker>) => void;
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
};

const handle = createHandler((message, transfer) => scope.postMessage(message, transfer));

scope.onmessage = ({ data }) => handle(data);
