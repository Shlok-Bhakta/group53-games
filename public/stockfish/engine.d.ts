export type StockfishModule = {
  listener?: (line: string) => void;
  locateFile?: (path: string) => string;
  instantiateWasm?: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance, module: WebAssembly.Module) => void) => object;
  ccall: (name: string, returns: null, types: string[], args: string[], options: { async: boolean }) => void;
  terminate?: () => void;
};

declare const Stockfish: (module: Partial<StockfishModule>) => Promise<StockfishModule>;
export default Stockfish;
