#!/usr/bin/env python3
import os
import sys
import subprocess
import json

SCRIPT = r"""
const fs = require('fs');
const path = require('path');
const acorn = require(path.join(process.cwd(), 'node_modules/acorn'));

const modulesDir = path.join(process.cwd(), 'src/renderer/modules');
const files = fs.readdirSync(modulesDir)
  .filter(f => f.endsWith('.js'))
  .map(f => path.join(modulesDir, f));

files.push(path.join(process.cwd(), 'src/renderer/app.js'));
['track-sort.js', 'lyrics-rtl.js', 'shapes.js'].forEach(f => {
  const p = path.join(process.cwd(), 'src/renderer', f);
  if (fs.existsSync(p)) files.push(p);
});

// Builtins, globals, and browser APIs
const BUILTINS = new Set([
  'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval',
  'requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback',
  'fetch', 'alert', 'confirm', 'prompt',
  'parseInt', 'parseFloat', 'isNaN', 'isFinite',
  'encodeURI', 'decodeURI', 'encodeURIComponent', 'decodeURIComponent',
  'escape', 'unescape',
  'eval',
  'Array', 'Object', 'String', 'Number', 'Boolean', 'Symbol', 'BigInt',
  'Function', 'Date', 'RegExp', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'URIError',
  'Map', 'Set', 'WeakMap', 'WeakSet',
  'Promise', 'Proxy', 'Reflect',
  'Math', 'JSON', 'Intl',
  'ArrayBuffer', 'DataView', 'Uint8Array', 'Int8Array', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array', 'Float32Array', 'Float64Array',
  'URL', 'URLSearchParams', 'Blob', 'File', 'FileReader', 'FormData', 'Headers', 'Request', 'Response',
  'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'FocusEvent', 'UIEvent',
  'Image', 'Audio', 'Option',
  'MutationObserver', 'ResizeObserver', 'IntersectionObserver',
  'AudioContext', 'webkitAudioContext', 'OfflineAudioContext',
  'MediaStream', 'MediaRecorder',
  'AbortController', 'AbortSignal',
  'Element', 'HTMLElement', 'HTMLMediaElement', 'HTMLAudioElement', 'Node', 'DocumentFragment',
  'PerformanceObserver', 'TextEncoder', 'TextDecoder', 'WebSocket', 'Worker',
  'atob', 'btoa', 'structuredClone', 'queueMicrotask', 'crypto',
  'Hls', 'ColorThief', 'require', '__riffLogError', 'AudioWorkletNode',
  'getComputedStyle'
]);

const declaredGlobals = new Set(BUILTINS);
const moduleASTs = [];

// Collect all declarations across all files
for (const file of files) {
  const code = fs.readFileSync(file, 'utf8');
  let ast;
  try {
    ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true });
  } catch (e) {
    console.error('Parse error in', file, e.message);
    process.exit(1);
  }
  moduleASTs.push({ file: path.basename(file), ast, code });

  function addPattern(pat, targetSet) {
    if (!pat) return;
    if (pat.type === 'Identifier') targetSet.add(pat.name);
    else if (pat.type === 'AssignmentPattern') addPattern(pat.left, targetSet);
    else if (pat.type === 'RestElement') addPattern(pat.argument, targetSet);
    else if (pat.type === 'ArrayPattern') {
      for (const el of pat.elements) if (el) addPattern(el, targetSet);
    } else if (pat.type === 'ObjectPattern') {
      for (const prop of pat.properties) {
        if (prop.type === 'Property') addPattern(prop.value, targetSet);
        else if (prop.type === 'RestElement') addPattern(prop.argument, targetSet);
      }
    }
  }

  function scanDeclarations(node) {
    if (!node) return;
    if (node.type === 'FunctionDeclaration' && node.id) {
      declaredGlobals.add(node.id.name);
    } else if (node.type === 'VariableDeclaration') {
      for (const decl of node.declarations) {
        addPattern(decl.id, declaredGlobals);
      }
    } else if (node.type === 'ExpressionStatement' && node.expression.type === 'AssignmentExpression') {
      const expr = node.expression;
      if (expr.left.type === 'MemberExpression' &&
          expr.left.object.type === 'Identifier' &&
          (expr.left.object.name === 'window' || expr.left.object.name === 'globalThis') &&
          expr.left.property.type === 'Identifier') {
        declaredGlobals.add(expr.left.property.name);
      }
    }
  }

  function walkScan(node) {
    if (!node) return;
    scanDeclarations(node);
    for (const key of Object.keys(node)) {
      if (key === 'loc' || key === 'range') continue;
      const val = node[key];
      if (Array.isArray(val)) {
        for (const c of val) if (c && typeof c.type === 'string') walkScan(c);
      } else if (val && typeof val.type === 'string') {
        walkScan(val);
      }
    }
  }
  walkScan(ast);
}

function addPattern(pat, targetSet) {
  if (!pat) return;
  if (pat.type === 'Identifier') targetSet.add(pat.name);
  else if (pat.type === 'AssignmentPattern') addPattern(pat.left, targetSet);
  else if (pat.type === 'RestElement') addPattern(pat.argument, targetSet);
  else if (pat.type === 'ArrayPattern') {
    for (const el of pat.elements) if (el) addPattern(el, targetSet);
  } else if (pat.type === 'ObjectPattern') {
    for (const prop of pat.properties) {
      if (prop.type === 'Property') addPattern(prop.value, targetSet);
      else if (prop.type === 'RestElement') addPattern(prop.argument, targetSet);
    }
  }
}

function hoistDeclarations(bodyNode, scope) {
  if (!bodyNode) return;
  const nodes = Array.isArray(bodyNode) ? bodyNode : (bodyNode.body && Array.isArray(bodyNode.body) ? bodyNode.body : []);
  for (const child of nodes) {
    if (!child) continue;
    if (child.type === 'FunctionDeclaration' && child.id) {
      scope.add(child.id.name);
    } else if (child.type === 'VariableDeclaration' && child.kind === 'var') {
      for (const d of child.declarations) {
        addPattern(d.id, scope);
      }
    }
  }
}

const undeclaredCalls = [];

function traverse(node, scope, file) {
  if (!node) return;

  let currentScope = scope;

  if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') {
    currentScope = new Set(scope);
    if (node.id && node.id.name) currentScope.add(node.id.name);
    for (const param of node.params) {
      addPattern(param, currentScope);
    }
    if (node.body && node.body.type === 'BlockStatement') {
      hoistDeclarations(node.body.body, currentScope);
    }
  } else if (node.type === 'BlockStatement' || node.type === 'CatchClause') {
    currentScope = new Set(scope);
    if (node.type === 'CatchClause' && node.param) {
      addPattern(node.param, currentScope);
    }
    if (node.type === 'BlockStatement') {
      hoistDeclarations(node.body, currentScope);
    }
  } else if (node.type === 'ForStatement' || node.type === 'ForOfStatement' || node.type === 'ForInStatement') {
    currentScope = new Set(scope);
    if (node.left && node.left.type === 'VariableDeclaration') {
      for (const d of node.left.declarations) addPattern(d.id, currentScope);
    }
  }

  if (node.type === 'VariableDeclaration') {
    for (const decl of node.declarations) {
      addPattern(decl.id, currentScope);
    }
  } else if (node.type === 'FunctionDeclaration' && node.id) {
    currentScope.add(node.id.name);
  }

  if (node.type === 'CallExpression') {
    if (node.callee.type === 'Identifier') {
      const name = node.callee.name;
      if (!currentScope.has(name) && !declaredGlobals.has(name)) {
        undeclaredCalls.push({
          file,
          name,
          line: node.loc.start.line
        });
      }
    }
  }

  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'range') continue;
    const val = node[key];
    if (Array.isArray(val)) {
      for (const child of val) {
        if (child && typeof child.type === 'string') {
          traverse(child, currentScope, file);
        }
      }
    } else if (val && typeof val.type === 'string') {
      traverse(val, currentScope, file);
    }
  }
}

for (const { file, ast } of moduleASTs) {
  const topScope = new Set();
  hoistDeclarations(ast.body, topScope);
  traverse(ast, topScope, file);
}

const grouped = {};
for (const item of undeclaredCalls) {
  if (!grouped[item.name]) grouped[item.name] = [];
  grouped[item.name].push(`${item.file}:${item.line}`);
}

console.log(JSON.stringify(grouped));
"""

res = subprocess.check_output(['node', '-e', SCRIPT], cwd=os.getcwd()).decode('utf-8')
data = json.loads(res.strip())

if not data:
    print("SUCCESS: No undeclared function calls found!")
    sys.exit(0)
else:
    print(f"FOUND {len(data)} undeclared function call names:")
    for name, locations in sorted(data.items()):
        print(f"  - {name} ({len(locations)} calls): {', '.join(locations[:8])}")
    sys.exit(1)
