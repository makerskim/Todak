// gas/src/*.gs를 이름순으로 한 vm 컨텍스트에 올리고, 최상위 함수와 const를 한 객체로 돌려준다.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../gas/src');

export function loadGas(globals = {}) {
  // 호스트 Date를 기본으로 넣어 vm 안팎의 Date가 같게 한다(fake-google이 주는 Date는 그 하위 클래스).
  const ctx = vm.createContext({ Date, ...globals });
  const names = [];
  for (const f of readdirSync(SRC).filter((n) => n.endsWith('.gs')).sort()) {
    const code = readFileSync(path.join(SRC, f), 'utf8');
    vm.runInContext(code, ctx, { filename: f });
    for (const m of code.matchAll(/^(?:function\s+(\w+)|(?:const|let|var)\s+(\w+))/gm)) names.push(m[1] || m[2]);
  }
  return vm.runInContext(`({${[...new Set(names)].join(',')}})`, ctx);
}

// 묶은 단일 파일(gas/dist/코드.gs)을 같은 방식으로 올린다.
export function loadGasFile(file, globals = {}) {
  const ctx = vm.createContext({ Date, ...globals });
  const code = readFileSync(file, 'utf8');
  vm.runInContext(code, ctx, { filename: path.basename(file) });
  const names = [...code.matchAll(/^(?:function\s+(\w+)|(?:const|let|var)\s+(\w+))/gm)].map((m) => m[1] || m[2]);
  return vm.runInContext(`({${[...new Set(names)].join(',')}})`, ctx);
}
