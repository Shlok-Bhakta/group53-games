import loadStockfish from "../../public/stockfish/engine.js";
import type { default as StockfishFactory, StockfishModule } from "../../public/stockfish/engine.d.ts";

const Stockfish: typeof StockfishFactory = loadStockfish;
import { parseSearch, type Eval } from "./review";

export const STOCKFISH_WASM_URL = "https://unpkg.com/stockfish@18.0.8/bin/stockfish-18-lite-single.wasm";
export const STOCKFISH_WASM_SHA256 = "qPvAXsaSC1bXSFgm3LAsX/0oJry/dRz5cwRvI3qQlvE=";

export async function sha256Base64(bytes: ArrayBuffer) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return btoa(String.fromCharCode(...digest));
}

const LINES = 2;

export type Engine = { analyse: (fen: string, ply: number, depth: number) => Promise<Eval> };

export async function startEngine(wasm: ArrayBuffer): Promise<Engine> {
  let lines: string[] = [];
  let waiting: { done: RegExp; resolve: () => void } | null = null;
  const engine: StockfishModule = await Stockfish({
    locateFile: (file) => file,
    instantiateWasm: (imports, done) => {
      void WebAssembly.instantiate(wasm, imports).then((r) => done(r.instance, r.module));
      return {};
    },
    listener: (line) => {
      lines.push(line);
      if (waiting?.done.test(line)) {
        const { resolve } = waiting;
        waiting = null;
        resolve();
      }
    },
  });
  const send = (command: string, done?: RegExp) =>
    new Promise<void>((resolve) => {
      if (done) waiting = { done, resolve };
      engine.ccall("command", null, ["string"], [command], { async: command.startsWith("go") });
      if (!done) resolve();
    });
  await send("uci", /^uciok/);
  await send(`setoption name MultiPV value ${LINES}`);
  await send("isready", /^readyok/);
  return {
    analyse: async (fen, ply, depth) => {
      lines = [];
      await send(`position fen ${fen}`);
      await send(`go depth ${depth}`, /^bestmove/);
      return parseSearch(lines, fen.split(" ")[1] === "w", ply);
    },
  };
}
