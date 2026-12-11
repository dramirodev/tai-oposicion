import { expect, it, vi } from 'vitest';
import React from 'react';
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { StudyMarkup } from '../src/shared/ui/StudyMarkup.js';
import { StudyCode } from '../src/shared/ui/StudyCode.js';
import { CodeExplanationView } from '../src/shared/ui/CodeExplanationView.js';
import { inferCodeLanguage, normalizeCodeLanguage } from '../src/shared/ui/study-code-language.js';
import { richHtml } from '../src/shared/presentation/study-text.js';

it('asigna claves a nodos transparentes y enlaces rechazados sin alterar su texto', () => {
  const errors = vi.spyOn(console, 'error');
  try {
    const { container, rerender } = render(React.createElement(StudyMarkup, {
      html: '<em>Uno</em><a>Dos</a><a href="javascript:alert(1)">Tres</a><a href="http://[">Cuatro</a>',
    }));
    expect(container.textContent).toBe('UnoDosTresCuatro');
    expect(container.querySelector('a')).toBeNull();
    rerender(React.createElement(StudyMarkup, { html: '<em>Cinco</em><a>Seis</a>' }));
    expect(container.textContent).toBe('CincoSeis');
    expect(errors.mock.calls.filter(args => args.some(value => String(value).includes('unique "key"')))).toEqual([]);
  } finally { errors.mockRestore(); }
});

it('conserva la estructura y etiquetas accesibles de la explicación de código', async () => {
  const { container } = render(React.createElement(StudyMarkup, { html: '<section class="card code-explanation" aria-labelledby="explanation-title"><h3 id="explanation-title">Explicación</h3><pre class="code-sample" tabindex="0"><code>int valor = 1;</code></pre><ol><li><p>Paso uno</p></li></ol></section>' }));
  expect(container.querySelector('section.code-explanation[aria-labelledby="explanation-title"]')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Explicación' })).toBeInTheDocument();
  expect(container.querySelector('pre.code-sample')).toHaveAttribute('tabindex', '0');
  expect(screen.getByText('Paso uno')).toBeInTheDocument();
});

it('resalta bloques largos de código sin sustituir su contenido', async () => {
  const { container } = render(React.createElement(StudyMarkup, { html: '<code class="cd blk">SELECT nombre FROM usuarios;</code>' }));
  await vi.waitFor(() => expect(container.querySelector('code.shiki .shiki-token')).toBeInTheDocument(), { timeout: 10000 });
  expect(container.querySelector('code').textContent).toContain('SELECT nombre FROM usuarios;');
  expect(container.querySelector('code')).toHaveAttribute('data-shiki-language', 'sql');
});

it('resalta código inline real en enunciados y opciones de respuesta', async () => {
  const question = 'Se ejecuta chmod 640 fichero.txt.';
  const option = 'chmod 764 fichero.txt';
  const { container } = render(React.createElement(StudyMarkup, {
    html: `<p class="question">${question.replace('chmod 640 fichero.txt', '<code class="cd">chmod 640 fichero.txt</code>')}</p><button><span class="answer"><code class="cd">${option}</code></span></button>`,
  }));

  await vi.waitFor(() => expect(container.querySelectorAll('code.cd.shiki .shiki-token').length).toBeGreaterThanOrEqual(2), { timeout: 10000 });
  expect(container.querySelector('.question code')?.textContent).toBe('chmod 640 fichero.txt');
  expect(container.querySelector('.answer code')?.textContent).toBe(option);
  expect(container.querySelectorAll('code.cd.shiki').length).toBe(2);
});

it('respeta los lenguajes declarados en el marcado y normaliza sus alias', async () => {
  const { container } = render(React.createElement(StudyMarkup, {
    html: '<p><code class="language-js">const valor = 1;</code></p><pre><code lang="yml">clave: valor</code></pre>',
  }));

  await vi.waitFor(() => expect(container.querySelectorAll('code.shiki .shiki-token').length).toBeGreaterThan(0), { timeout: 10000 });
  expect(container.querySelector('code.language-js')).toHaveAttribute('data-shiki-language', 'javascript');
  expect(container.querySelector('pre code')).toHaveAttribute('data-shiki-language', 'yaml');
});

it('usa el contexto de la pregunta para resaltar una opción JSON malformada del banco real', async () => {
  const questions = JSON.parse(readFileSync('public/data/T3.08.json', 'utf8'));
  const question = questions.find(({ i }) => i === 'AS04-P1-R-04');
  expect(question).toBeDefined();
  const option = question.a[3];
  const { container } = render(React.createElement(StudyMarkup, {
    html: richHtml(option),
    languageContext: question.q,
  }));

  await vi.waitFor(() => expect(container.querySelector('code.shiki[data-shiki-language="json"] .shiki-token')).toBeInTheDocument(), { timeout: 10000 });
  expect(container.querySelector('code')?.textContent).toBe(option);
});

it.each([
  ['{"menu": { "id": "file", "popup": { "menuitem": [ {"value": "Open"} ]} ]}', 'json'],
  ['<xs:complexType><xs:element name="item" /></xs:complexType>', 'xml'],
  ['@Test void testException() { assertThrows(Exception.class, action); }', 'java'],
  ['printf("%d", valor);', 'c'],
  ['firewall-cmd --permanent --zone=public --add-rich-rule=rule', 'bash'],
  ['DROP TABLE usuarios;', 'sql'],
  ['fn main() { println!("hola"); }', 'text'],
])('clasifica conservadoramente fragmentos %s como %s', (code, language) => {
  expect(inferCodeLanguage(code)).toBe(language);
});

it('usa una mención inequívoca del lenguaje en el contexto cuando el fragmento no basta', () => {
  expect(inferCodeLanguage('{ "menu", "id" }', undefined, 'Indique cuál de estos contenidos pertenece a JSON válido')).toBe('json');
  expect(inferCodeLanguage('{ "menu", "id" }', 'java', 'Indique cuál pertenece a JSON')).toBe('java');
  expect(inferCodeLanguage('@Firma', undefined, 'Esta pregunta se resuelve usando Java')).toBe('text');
  expect(inferCodeLanguage('</td></tr><tr><td>', undefined, 'Si se define la regla CSS tr:nth-child(2) sobre HTML')).toBe('html');
  expect(inferCodeLanguage('private static int i = 3;', undefined, 'Declaración en C#')).toBe('csharp');
  expect(inferCodeLanguage('enum Color { rojo, azul };', undefined, 'En C++, tras declarar enum')).toBe('cpp');
});

it('distingue JavaScript de los falsos indicios de Java y C#', () => {
  expect(inferCodeLanguage('const longitud = texto.length;', undefined, 'Código JavaScript')).toBe('javascript');
  expect(inferCodeLanguage('const resultado = condicion ? cierto : falso;', undefined, 'Código JavaScript')).toBe('javascript');
});

it('reconoce JSX y TSX antes de clasificar sus etiquetas como HTML y evita confundir genéricos o estereotipos', () => {
  expect(inferCodeLanguage('const vista = <MiComponente valor={actual} />;', undefined, 'Componente React con JSX')).toBe('jsx');
  expect(inferCodeLanguage('const vista = <MiComponente valor={actual} />;', undefined, 'Componente React con TypeScript y TSX')).toBe('tsx');
  expect(inferCodeLanguage('<div class="contenido">Texto</div>')).toBe('html');
  expect(inferCodeLanguage('<T>')).toBe('text');
  expect(inferCodeLanguage('<T>', undefined, 'Etiqueta XML <T>')).toBe('xml');
  expect(inferCodeLanguage('<<Class>>')).toBe('text');
  expect(inferCodeLanguage('public class GenericClass<T> {…}', undefined, 'En Java')).toBe('java');
});

it('normaliza las etiquetas de texto plano que admite Shiki', () => {
  expect(normalizeCodeLanguage('plain')).toBe('text');
  expect(normalizeCodeLanguage('plaintext')).toBe('text');
});

it.each([
  ['System.out.println(i);', 'java'],
  ['static int main(String[] args)', 'java'],
  ['print("Python")', 'python'],
  ['int? Telefono', 'csharp'],
  ['Console.WriteLine("Hola")', 'csharp'],
  ['std::cout << valor;', 'cpp'],
  ['<?php echo $nombre; ?>', 'php'],
  ['xmlns:xs="http://www.w3.org/2001/XMLSchema"', 'xml'],
  ['<?xml version="1.0" encoding="UTF-8"?><alumno><id>1</id></alumno>', 'xml'],
  ['#include <stdio.h>\nint main(void)', 'c'],
  ['NULL', 'sql'],
  ['UPDATE', 'sql'],
  ['INNER JOIN', 'sql'],
  ['GRANT', 'sql'],
  ['CREATE', 'sql'],
  ['<h1>', 'html'],
  ['<nav>', 'html'],
  ['<a>', 'html'],
  ['p span { color: red; }', 'css'],
  ['tr:nth-child(2) {color: red;}', 'css'],
  ['chmod', 'bash'],
  ['grep', 'bash'],
  ['passwd -n 10 -x 60 -w 7 -i 4 anabel', 'bash'],
  ['git config --global user.name "Pablo Arellano"', 'bash'],
  ['Get-Process', 'powershell'],
  ['Cl@ve permanente', 'text'],
  ['@firma es el servicio de validación', 'text'],
])('elige el resaltador %s como %s', (code, language) => {
  expect(inferCodeLanguage(code)).toBe(language);
});

it('no resalta como código el nombre Cl@ve ni partes de una URL de cita', () => {
  expect(new DOMParser().parseFromString(richHtml('Cl@ve y @firma'), 'text/html').querySelectorAll('code.cd')).toHaveLength(0);
  expect(new DOMParser().parseFromString(richHtml('Fuente: https://boe.es/buscar/doc.php?id=BOE-A-2013-12887#a14'), 'text/html').querySelectorAll('code.cd')).toHaveLength(0);
});

it('no conserva tokens del fragmento previo cuando cambia el código de StudyCode', async () => {
  const { container, rerender } = render(React.createElement(StudyCode, { code: 'SELECT nombre FROM t;', language: 'sql' }));
  await vi.waitFor(() => expect(container.querySelector('code.shiki .shiki-token')).toBeInTheDocument(), { timeout: 10000 });
  rerender(React.createElement(StudyCode, { code: 'echo "hola mundo";', language: 'bash' }));
  expect(container.querySelector('code')?.textContent).toBe('echo "hola mundo";');
  await vi.waitFor(() => expect(container.querySelector('code[data-shiki-language="bash"].shiki .shiki-token')).toBeInTheDocument(), { timeout: 10000 });
});

it('resalta el código también dentro de los pasos y explicaciones', async () => {
  const { container } = render(React.createElement(CodeExplanationView, { explanation: {
    questionId: 'test', contentRevision: 'test', editorialStatus: 'reviewed', language: 'Java', snippet: 'int valor = 1;',
    result: { kind: 'output', value: '0' }, steps: [{ title: 'Condición', explanation: 'System.out.println(i); se ejecuta después.' }],
    distractors: [{ optionIndex: 0, explanation: 'El bucle no llega a ejecutar System.out.println(i).' }],
    limitation: 'Análisis del fragmento Java.', sources: [],
  } }));
  await vi.waitFor(() => expect(container.querySelectorAll('code.shiki[data-shiki-language="java"]')).toHaveLength(4), { timeout: 10000 });
  expect(container.querySelector('.code-sample code')?.textContent).toBe('int valor = 1;');
  expect(container.querySelector('ol li code')?.textContent).toBe('System.out.println(i);');
}, 12000);
