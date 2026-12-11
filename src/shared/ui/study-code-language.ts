const SUPPORTED_LANGUAGES = new Set([
  'bash', 'c', 'cpp', 'csharp', 'css', 'html', 'java', 'javascript', 'jsx', 'json',
  'json5', 'jsonc', 'php', 'powershell', 'python', 'scss', 'shell', 'shellsession',
  'sql', 'tsx', 'typescript', 'xml', 'yaml',
]);

const LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
  'c++': 'cpp', cxx: 'cpp', 'c#': 'csharp', cs: 'csharp',
  htm: 'html', js: 'javascript', jsx: 'jsx', node: 'javascript',
  'pl/sql': 'sql', plsql: 'sql', postgres: 'sql', postgresql: 'sql', ps1: 'powershell', py: 'python',
  plain: 'text', plaintext: 'text', sh: 'bash', shell: 'bash', ts: 'typescript', tsx: 'tsx', txt: 'text',
  yml: 'yaml',
};

const CONTEXT_LANGUAGE_PATTERNS: readonly [RegExp, string][] = [
  [/\btsx\b/gi, 'tsx'],
  [/\btypescript\b/gi, 'typescript'],
  [/\bjsx\b/gi, 'jsx'],
  [/\bjavascript\b/gi, 'javascript'],
  [/\b(?:c\+\+|cpp)(?![\w#+-])/gi, 'cpp'],
  [/\b(?:c#|csharp|c sharp)(?![\w#+-])/gi, 'csharp'],
  [/\b(?:powershell|power shell)\b/gi, 'powershell'],
  [/\b(?:python|php|java|jsonc|json5|json|xml|xsd|html|css|scss|sass|sql|pl\/sql|postgres(?:ql)?|bash|shell)\b/gi, 'language'],
  [/\b(?:en|lenguaje|programa|código)\s+(?:el\s+lenguaje\s+)?c(?![\w#+-])/gi, 'c'],
];

function languageFromContext(context: string | undefined): string | null {
  if (!context) return null;
  if (/\btsx\b/i.test(context)) return 'tsx';
  if (/\bjsx\b/i.test(context)) return 'jsx';
  const uniqueMatches = new Set<string>();
  for (const [pattern, language] of CONTEXT_LANGUAGE_PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of context.matchAll(pattern)) {
      if (language !== 'language') uniqueMatches.add(language);
      else {
        const normalized = normalizeCodeLanguage(match[0]);
        if (normalized) uniqueMatches.add(normalized);
      }
    }
  }
  return uniqueMatches.size === 1 ? [...uniqueMatches][0] : null;
}

function hasJsxSyntax(code: string): boolean {
  if (/<[A-Za-z][^<>]*>\s*$/.test(code.trim()) && !/\/>/.test(code) && !/=\s*\{/.test(code)) return false;
  return /(?<!<)<[A-Z][\w.$]*(?:\s+[^<>]*\/>|\s+[a-z][\w:-]*\s*=)/.test(code)
    || /<[a-z][\w:-]*\s+[^<>]*=\s*\{/.test(code)
    || /<[a-z][\w:-]*\s*>\s*\{/.test(code)
    || /(?:const|let|var)\s+\w+\s*=\s*(?<!<)<[A-Za-z][\w.:$-]*(?:\s+[^<>]*)?\/?>/.test(code);
}

function fitsLanguageContext(code: string, language: string): boolean {
  const value = code.trim();
  if (!value || /[¿¡]/.test(value) || /^@(?:Firma|GEO)\b|^Cl@ve\b/i.test(value)) return false;
  if (language === 'json') return /^(?:\{|\[)/.test(value) && (value.match(/"[^"\n]+"/g)?.length || 0) >= 2;
  if (language === 'xml') return /<\/?[A-Za-z][^>]*>|\b(?:xs|xsd|xsi):[A-Za-z_]/i.test(value);
  if (/[{}()[\];=<>+\-*/%!&|.:]/.test(value)) return value.length >= 3;
  return /^[a-z0-9_$-]{2,40}$/i.test(value);
}

export function normalizeCodeLanguage(language: string | undefined): string | null {
  const candidate = language?.trim().toLowerCase().replace(/^(?:language|lang)[-_:]/, '');
  if (!candidate) return null;
  const alias = Object.prototype.hasOwnProperty.call(LANGUAGE_ALIASES, candidate) ? LANGUAGE_ALIASES[candidate] : undefined;
  const normalized = alias || candidate;
  return normalized === 'text' || SUPPORTED_LANGUAGES.has(normalized) ? normalized : null;
}

const HTML_TAGS_RE = /<\/?(?:html|head|body|title|meta|link|base|style|script|noscript|div|p|span|a|br|hr|h[1-6]|header|footer|nav|main|section|article|aside|figure|figcaption|ul|ol|li|dl|dt|dd|table|thead|tbody|tfoot|tr|td|th|caption|colgroup|col|form|input|button|select|option|optgroup|textarea|label|fieldset|legend|datalist|output|progress|meter|img|picture|source|video|audio|track|canvas|svg|iframe|embed|object|param|map|area|pre|code|blockquote|cite|q|abbr|strong|em|b|i|u|s|small|mark|sub|sup|time|details|summary|dialog|template|slot|!doctype)\b/i;

export function inferCodeLanguage(code: string, declaredLanguage?: string, context?: string) {
  const explicit = normalizeCodeLanguage(declaredLanguage);
  if (explicit) return explicit;
  const contextual = languageFromContext(context);

  if (hasJsxSyntax(code)) {
    if (contextual === 'tsx' || contextual === 'typescript') return 'tsx';
    return 'jsx';
  }

  if (/^\s*(?:<\?xml\b|xmlns:[\w.-]+\s*=|<(?:xs|xsd|xsi):[A-Za-z_]|(?:xs|xsd|xsi):[A-Za-z_])/i.test(code)) return 'xml';
  if (/^\s*<\?php\b/i.test(code)) return 'php';
  if (/^\s*<%[@=!]?/.test(code)) return /Integer|session|request|response|out\./.test(code) ? 'java' : 'html';
  if (/^\s*[\[{][\s\S]*?"(?:[^"\\]|\\.)+"\s*:/m.test(code)) return 'json';
  if (/^\s*(?:SELECT\b|FROM\b|WHERE\b|CREATE\s+(?:OR\s+REPLACE\s+)?(?:UNIQUE\s+)?(?:TABLE|VIEW|INDEX|SCHEMA|PROCEDURE|FUNCTION|TRIGGER)\b|INSERT(?:\s+INTO)?\b|UPDATE\s+[\w.]+\s+(?:[\w.]+\s+)?SET\b|DELETE(?:\s+FROM)?\b|DROP\s+(?:TABLE|VIEW|INDEX|SCHEMA|PROCEDURE|FUNCTION|TRIGGER)\b|ALTER\s+(?:TABLE|VIEW|SCHEMA)\b|MODIFY\s+TABLE\b|LOAD\s+DATA(?:\s+LOCAL)?\s+INFILE\b|GROUP\s+BY\b|ORDER\s+BY\b|HAVING\b|JOIN\b|GRANT\b|REVOKE\b|ROLLBACK\b|COMMIT\b|SAVEPOINT\b|TRUNCATE(?:\s+TABLE)?\b)/i.test(code)
    || /^\s*(?:NULL|UPDATE|INSERT|DELETE|CREATE|ALTER|DROP|SELECT|DISTINCT|UNION(?:\s+ALL)?|(?:INNER|LEFT|RIGHT|FULL|CROSS|NATURAL)(?:\s+OUTER)?\s+JOIN|PRIMARY\s+KEY|FOREIGN\s+KEY|NOT\s+NULL|WITH\s+GRANT\s+OPTION|GRANT\s+OPTION\s+FOR|LIKE|BETWEEN|COUNT\(\*\))(?:\s|$|;|\.)/.test(code)) return 'sql';
  if (HTML_TAGS_RE.test(code) && !(contextual === 'xml' && !/html|div|span|tr|td|table|h[1-6]|meta|link|nav|form|input/i.test(code))) return 'html';
  if (/(?:^|\n|\s)(?:[.#*]|(?:html|body|div|p|span|a|h[1-6]|tr|td|th|table|ul|ol|li|input|button|header|footer|nav|section|main|article)\b)[^;{}\n]*\{[^{}]*(?:[a-z-]+\s*:\s*[^;{}]+|\.{3}|…)[^{}]*\}/im.test(code)) return 'css';
  if (/^\s*(?:Get|Set|New|Remove|Add|Clear|Start|Stop|Restart|Test|Invoke|Export|Import)-[A-Z][A-Za-z]+\b/.test(code)) return 'powershell';
  if (/^\s*(?:#!.*\b(?:bash|sh)|(?:echo|export|cd|pwd|grep|egrep|fgrep|awk|sed|chmod|chown|chgrp|mkdir|rmdir|rm|touch|ls|cp|mv|cat|find|tar|gzip|gunzip|unzip|ssh|scp|sudo|apt-get|apt-cache|dpkg|systemctl|journalctl|ps|kill|ping|ip|ifconfig|ipconfig|nslookup|traceroute|netstat|route|mount|umount|df|du|head|tail|cut|sort|uniq|wc|xargs|curl|wget|git|docker|kubectl|firewall-cmd|iptables|passwd|mysql|mysqldump|psql|rpm|crontab|useradd|usermod|groupadd|umask|ln)(?:\s|$))/m.test(code)) return 'bash';
  if (/\b(?:using\s+System\s*;|namespace\s+[\w.]+|Console\.(?:Write|Read)|(?:bool|byte|char|decimal|double|float|int|long|object|sbyte|short|string|uint|ulong|ushort|DateTime|Guid)\s*\?\s+[A-Za-z_]\w*)/m.test(code)) return 'csharp';
  if (/\b(?:std::|cout\s*<<)|#include\s*[<"](?:iostream|vector|string|map|set|algorithm)/m.test(code)) return 'cpp';
  if (/@(?:Test|Override|ManyToMany|JoinTable|JoinColumn)\b|\b(?:System\.out\.print|(?:public\s+)?static\s+(?:void|int)\s+main\s*\(\s*String\s*\[\]|(?:public|private|protected)?\s*(?:class|interface)\s+\w+\s*\{|int\s*\[\s*\]\s+\w+\s*=|\bextends\s+[A-Z]\w*)/.test(code)) return 'java';
  if (/\b(?:def\s+\w+\s*\(|elif\s|self\.|None\b|True\b|False\b)|(?<![\w.])print\s*\(/.test(code)) return 'python';
  if (/\b(?:interface|type)\s+\w+|:\s*(?:string|number|boolean)\b|\bas\s+const\b/.test(code)) return 'typescript';
  if (/\b(?:public|private|protected)\s+(?:static\s+)?(?:class|void|int|String|boolean)\b|\bSystem\.out\.print/.test(code)) {
    return contextual && /^(?:csharp|cpp|c|typescript)$/.test(contextual) && !/\bSystem\.out\.print|\bString\s*\[\]/.test(code) ? contextual : 'java';
  }
  if (/#include\s*[<"]|\bint\s+main\s*\(|\bprintf\s*\(/.test(code)) return 'c';
  if (/\b(?:const|let|var)\s+\w+|\bfunction\s+\w+|=>|\bconsole\.\w+/.test(code)) return 'javascript';
  if (/<\/?[A-Za-z][\w:-]*(?:\s[^<>]*)?\/?>/.test(code) && (contextual === 'xml' || /<\/[A-Za-z][\w:-]*>/.test(code) || /\s[\w:-]+\s*=/.test(code))) return 'xml';
  if (contextual && fitsLanguageContext(code, contextual)) return contextual;
  return 'text';
}
