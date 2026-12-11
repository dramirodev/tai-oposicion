import { escapeHtml as esc } from './format.ts';

type Span = [number, number];
// Resalta en negrita (HTML ya escapado) el fragmento de respuesta que mejor coincide con la explicación.
const STOP = new Set('para como pero este esta estos estas esos esas sobre entre desde hasta cada todo todos toda todas otro otra otros otras puede pueden será serán solo sólo tiene tienen según cuando donde mientras ellos ellas dicho dicha cual cuales'.split(' '));
const normalizeWord = (word: string) => word.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ]/g, '');
export function hiliteHtml(sourceTextInput: unknown, answerTextInput: unknown): string {
  const escapeHtml = (text: unknown) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const sourceText = String(sourceTextInput || ''), answerText = String(answerTextInput || '');
  const tokens = sourceText.split(/(\s+)/);
  const wordTokenIndexes: number[] = [];
  tokens.forEach((token, tokenIndex) => { if (token && !/^\s+$/.test(token)) wordTokenIndexes.push(tokenIndex); });
  if (!answerText.trim() || !wordTokenIndexes.length) return richCitationMarkup(sourceText, null, escapeHtml);
  const normalizedWords = wordTokenIndexes.map(tokenIndex => normalizeWord(tokens[tokenIndex]));
  const answerKeywords = new Set(answerText.split(/\s+/).map(normalizeWord).filter(word => word.length > 3 && !STOP.has(word) || /^\d+$/.test(word)));
  if (!answerKeywords.size || !wordTokenIndexes.length) return richCitationMarkup(sourceText, null, escapeHtml);
  const isAnswerKeyword = normalizedWords.map(word => answerKeywords.has(word));
  let bestMatch: { startIndex: number; endIndex: number; score: number; matchedKeywordCount: number } | null = null;
  const maximumWindowLength = Math.min(wordTokenIndexes.length, answerKeywords.size * 2 + 6);
  for (let startWordIndex = 0; startWordIndex < wordTokenIndexes.length; startWordIndex++) {
    if (!isAnswerKeyword[startWordIndex]) continue;
    const matchedKeywords = new Set<string>();
    for (let endWordIndex = startWordIndex; endWordIndex < Math.min(wordTokenIndexes.length, startWordIndex + maximumWindowLength); endWordIndex++) {
      if (isAnswerKeyword[endWordIndex]) matchedKeywords.add(normalizedWords[endWordIndex]);
      if (!isAnswerKeyword[endWordIndex]) continue;
      const score = matchedKeywords.size - (endWordIndex - startWordIndex + 1 - matchedKeywords.size) * 0.15;
      if (!bestMatch || score > bestMatch.score + 1e-9 || (Math.abs(score - bestMatch.score) < 1e-9 && endWordIndex - startWordIndex < bestMatch.endIndex - bestMatch.startIndex)) {
        bestMatch = { startIndex: startWordIndex, endIndex: endWordIndex, score, matchedKeywordCount: matchedKeywords.size };
      }
    }
  }
  if (!bestMatch || bestMatch.matchedKeywordCount < Math.min(2, answerKeywords.size)) return richCitationMarkup(sourceText, null, escapeHtml);
  const firstTokenIndex = wordTokenIndexes[bestMatch.startIndex], lastTokenIndex = wordTokenIndexes[bestMatch.endIndex];
  const emphasis: Span = [tokens.slice(0, firstTokenIndex).join('').length, tokens.slice(0, lastTokenIndex + 1).join('').length];
  return richCitationMarkup(sourceText, emphasis, escapeHtml);
}

// ───────── lectura atenta (contra los fallos por velocidad) ─────────
// Palabras que cambian el sentido: negaciones, excepciones, absolutos, restrictivos y cifras/plazos.
const KW = /(?<![\p{L}\d])(NO|NUNCA|NINGUN[OA]S?|NADA|SIEMPRE|TODOS|TODAS|SOLO|SÓLO|ÚNICAMENTE|EXCLUSIVAMENTE|EXCEPTO|SALVO|INCORRECT[OA]S?|FALS[OA]S?|VERDADER[OA]S?|CORRECT[OA]S?|MÁXIM[OA]S?|MÍNIM[OA]S?|SIN|MENOS|MÁS|ANTES|DESPUÉS|HÁBILES|NATURALES)(?![\p{L}\d])|(?<![\p{L}\d])\d[\d.,]*(?:\s?(?:%|bits?|bytes?|GB|MB|KB|Mbps|Gbps|MHz|GHz|días?|meses|años?|horas?|segundos?|puertos?))?/giu;
export function claveSpans(text: unknown): Span[] {
  const textValue = String(text ?? ''), spans: Span[] = []; let match: RegExpExecArray | null; KW.lastIndex = 0;
  while ((match = KW.exec(textValue))) {
    const matchedKeyword = match[0];
    // «NO», «MÁS», «SIN»… en minúscula son palabras corrientes: solo se marcan en mayúsculas o los términos fuertes
    const flojo = /^(no|más|sin|menos|antes|después|correct[oa]s?|verdader[oa]s?|todos|todas|solo|sólo|nada)$/i.test(matchedKeyword) && matchedKeyword !== matchedKeyword.toUpperCase();
    if (flojo) continue;
    if (match.index === KW.lastIndex) KW.lastIndex++;
    spans.push([match.index, match.index + matchedKeyword.length]);
  }
  return spans;
}

// ───────── código: detección y marcado (SQL, comandos, etiquetas, funciones, rutas…) ─────────
const SQL_KW = 'ALTER|MODIFY|ADD|COLUMN|TABLE|CREATE|DROP|SAVEPOINT|INTO|SELECT|FROM|WHERE|GROUP BY|ORDER BY|HAVING|LEFT OUTER JOIN|RIGHT OUTER JOIN|FULL OUTER JOIN|LEFT JOIN|RIGHT JOIN|INNER JOIN|CROSS JOIN|NATURAL JOIN|JOIN|ON|AS|AND|OR|NOT NULL|NOT|NULL|IS|IN|BETWEEN|LIKE|DISTINCT|UNION ALL|UNION|INSERT INTO|VALUES|UPDATE|SET|DELETE FROM|CREATE TABLE|CREATE VIEW|CREATE INDEX|CREATE SCHEMA|ALTER TABLE|DROP TABLE|DROP VIEW|DROP INDEX|PRIMARY KEY|FOREIGN KEY|REFERENCES|GRANT|REVOKE|COMMIT|ROLLBACK|TRUNCATE|ASC|DESC|LIMIT|EXISTS|ALL|ANY|COUNT|SUM|AVG|MAX|MIN|DOMAIN|ASSERTION|TRIGGER|PROCEDURE|FUNCTION';
const SQL_KW_RE = new RegExp('(?<![\\p{L}\\d_])(' + SQL_KW + ')(?![\\p{L}\\d_])', 'gu');
const SQL_START = /(?<![\p{L}\d_])(SELECT\s|INSERT\s+(?:INTO|TO)\s|UPDATE\s+[\p{L}_][\p{L}\d_.]*(?:\s+(?:AS\s+)?[\p{L}_][\p{L}\d_]*)?\s+SET\b|DELETE\s+FROM\s|CREATE\s+(?:OR\s+REPLACE\s+)?(?:UNIQUE\s+)?(?:TABLE|VIEW|INDEX|DATABASE|SCHEMA|PROCEDURE|FUNCTION|TRIGGER)\s|ALTER\s+(?:TABLE|VIEW|DATABASE|SCHEMA)\s|DROP\s+(?:TABLE|VIEW|INDEX|DATABASE|SCHEMA|PROCEDURE|FUNCTION|TRIGGER)\s|TRUNCATE\s+TABLE\s|(?<!\bWITH\s+)GRANT\s|REVOKE\s)/giu;
// una sentencia SELECT necesita FROM sin abrir prosa en español; CREATE/ALTER/DROP exigen estructura SQL; GRANT/REVOKE exigen ON/TO/FROM
const sqlCompleta = (statement: string): boolean => {
  if (/^select\b/i.test(statement)) {
    if (/^select\s+(?:en|de|la|el|los|las|y|o|para|por|que|con|sin|grupos|como|es|son|se)(?![\p{L}\d_.])/iu.test(statement)) return false;
    return /\bfrom\b/i.test(statement);
  }
  if (/^(?:grant|revoke)\b/i.test(statement)) {
    if (/^(?:grant|revoke)\s+(?:option|permite|para|se|es|de|en|el|la|los|las|un|una)(?![\p{L}\d_.])/iu.test(statement)) return false;
    return /\b(on|to|from)\b/i.test(statement);
  }
  if (/^(?:create|alter|drop)\s+(?:table|view|index|database|schema|procedure|function|trigger)\b/i.test(statement)) {
    return !/^(?:create|alter|drop)\s+\w+\s+(?:mediante|permite|para|es|son|se|en|de|con|por|la|el|los|las|un|una|que|cuando)(?![\p{L}\d_.])/iu.test(statement);
  }
  return true;
};
const SQL_WORDS = /(?<![\p{L}\d_])(ORDER BY|GROUP BY|(?:LEFT|RIGHT|FULL)(?: OUTER)? JOIN|INNER JOIN|CROSS JOIN|NATURAL JOIN|PRIMARY KEY|FOREIGN KEY|NOT NULL|WITH GRANT OPTION|GRANT OPTION FOR|(?:CREATE|ALTER|DROP|UPDATE|DELETE) (?:TABLE|VIEW|INDEX|SCHEMA|DOMAIN|ASSERTION|TRIGGER|PROCEDURE|FUNCTION)|UNION(?: ALL)?|SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|WHERE|HAVING|DISTINCT|COMMIT|ROLLBACK|TRUNCATE|SAVEPOINT|GRANT|REVOKE|LIKE|BETWEEN|NULL|COUNT\(\*\))(?![\p{L}\d_])/gu;
const UNAMBIGUOUS_CMDS = '(?:chmod|chown|chgrp|grep|egrep|fgrep|sudo|ping|ssh|scp|ifconfig|ipconfig|nslookup|traceroute|tracert|pathping|netstat|systemctl|journalctl|mkdir|rmdir|rsync|apt-get|apt-cache|dpkg|umask|crontab|passwd|useradd|usermod|userdel|groupadd|iptables|firewall-cmd|tcpdump|nmap|whoami|uname|xargs|gunzip|bzip2|netsh|robocopy|xcopy|tasklist|taskkill|gpupdate|regedit|mysqldump|mysql|psql|rpm|curl|wget|ln|git\\s+(?:add|commit|push|pull|clone|status|log|branch|checkout|merge|rebase|init|fetch|diff|stash|reset|remote|tag|config|cherry-pick|revert|show|restore|switch|rm|mv)|docker\\s+(?:run|build|ps|pull|push|exec|images|compose|stop|rm|start)|kubectl\\s+(?:get|apply|describe|delete|logs|exec)|net\\s+(?:user|use|share|start|stop|stat|localgroup|accounts)|(?:Get|Set|New|Remove|Add|Clear|Start|Stop|Restart|Test|Invoke|Export|Import)-[A-Z][A-Za-z]+)';
const CONTEXTUAL_CMDS = '(?:ls|cd|cp|mv|rm|cat|echo|find|ps|kill|df|du|head|tail|sort|uniq|wc|cut|awk|sed|tr|diff|touch|tar|gzip|unzip|zip|mount|umount|ip|route|ss|dig|arp|nc)';
const CMD_PREFIX_RE = new RegExp('(?<![\\w-])(?:' + UNAMBIGUOUS_CMDS + '\\b|' + CONTEXTUAL_CMDS + '(?=\\s+(?:-{1,2}[\\w-]+|\\/[\\w.*-]+|[~.]\\/|\\S+\\.[a-z0-9]{1,5}\\b|[a-zA-Z_][\\w.-]*\\s+\\|)))', 'g');
const CLI_ARG_PART = /^(?:--?[\w-]+(?:=(?:"[^"\n]*"|'[^'\n]*'|[\w./*:-]+))?|"(?:[^"\n]|\\")*"|'(?:[^'\n]|\\')*'|\/[\w.*\/-]*|[ugoa]*[+-=][rwxXstugo]+|\d{3,4}|[\w-]+(?:\.[\w-]+)+|[|>]|<|\|{1,2}|&&)$/;
const CLI_PROSE_STOP = /^(?:y|o|e|u|en|de|del|la|el|los|las|un|una|para|por|con|sin|que|se|es|son|como|sobre|entre|desde|hasta|realiza|muestra|permite|devuelve|busca|sirve|crea|borra|elimina|cambia|asigna|copia|mueve|imprime|establece|lista|hace|son|será|tiene|tienen|hacia|tras|cuando|donde)$/i;
const CLI_CONTEXT_RE = /\b(?:comando|opci[oó]n|par[aá]metro|flag|linux|unix|bash|shell|terminal|consola|git|docker|kubectl|chmod|chown|chgrp|grep|find|ls|ps|tar|ssh|scp|curl|wget|mysql|passwd|rpm|apt-get|nmap|netstat|ifconfig|ipconfig|route|iptables|firewall-cmd|systemctl|crontab|umask|ln|cp|mv|rm|mkdir|rsync|sudo|kill|sort|cut|head|tail|wc|df|du|mount|unzip|gzip)\b/i;
const SIGN_PROFILE_CONTEXT_RE = /\b(?:XAdES|CAdES|PAdES|perfil(?:es)?\s+(?:m[ií]nimo|de\s+firma)|pol[ií]tica\s+de\s+firma|Timestamped|BES|EPES)\b/i;

const CODE_RES = [
  /<\?php[\s\S]*?(?:\?>|$)/g,                                                              // PHP
  /<\?xml\b[^>]*\?>\s*<([A-Za-z][\w:-]*)\b[^>]*>[\s\S]*?<\/\1>/g,                           // documento XML con prolog y elemento raíz
  /<\?xml\b[\s\S]*?\?>/gi,                                                                 // XML prolog suelto
  /<%[@=!]?[\s\S]*?%>/g,                                                                   // JSP directives / scriptlets
  /<(table|ul|ol)\b[^>]*>[\s\S]*?<\/\1>/gi,                                                 // bloques HTML completos como <table>...</table>
  /<\/?[A-Za-z][\w:-]*(?:\s[^<>]*)?\/?>/g,                                                  // etiquetas HTML/XML y genéricos <tipo>
  /(?<![\w.])\/(?:etc|var|usr|home|s?bin|dev|proc|tmp|opt|root|lib|boot|mnt|media|srv|sys|run)(?:\/[\w.*-]+)*/g,             // rutas Linux
  /(?<![\w.-])[a-z0-9_][\w-]*\.(?:php|java|js|ts|py|xml|html|css|conf|sh|sql|json|ini|txt|log|yml|yaml|cfg|bat|tar|gz|zip)\b/g, // ficheros
  /(?<=^|[\s(])--?[A-Za-z][\w-]*(?=[\s.,;:)]|$)/g,                                         // opciones -R, --force
  /(?<![\p{L}\d_$.-])[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\((?:[^()]|\([^()]*\))*\)/gu,  // llamadas f(...), a.b(...) (sin tr:nth-child)
  /\b(?:for|while|if|switch)\s*\((?:[^()]|\([^()]*\))*\)/g,                                 // cabeceras for/while/if/switch
  /(?<![\p{L}\d_$])(?!(?:operador|comparación|expresión|símbolo)\b)(?:\([^()\n]+\)|\$?[\w$.]+|["'][^"'\n]*["'])(?:\s*[+\-*/%]\s*(?:\([^()\n]+\)|\$?[\w$.]+))*\s*(?:===?|!==?)\s*(?!(?:significa|indica|devuelve|comprueba|representa|es|son|entre|para|en|que)\b)(?:\([^()\n]+\)|["'‘’“”][^"'‘’“”\n]*["'‘’“”]|[\w$.]+)(?:\s*\?\s*[^:\n?,;¿¡]+:\s*(?:[\w$]+(?:\s*[+\-*/%]\s*[\w$]+)?|["'][^"'\n]*["']))?/gu, // expresiones a == b, (a + b) % 2 == 0 ? c + 4 : c - 2
  /[^\s]*(?:===?|!==?|\+\+|->|=>|&&|\|\|)[^\s]*/g,                                         // operadores
  /(?<![\p{L}\d_$-])(?:--[A-Za-z_$][\w$]*|[A-Za-z_$][\w$]*--)(?![\p{L}\d_$-])/gu,           // decrementos --x, y-- (sin permisos rwxrw-r--)
  /(?<![\p{L}\d_$])[A-Za-z_$][\w$.]*=(?:"[^"\n]*"|'[^'\n]*'|[&*]?[\w$]+(?:[.-][\w$]+)*)/gu, // a=b, A.a=B.b, encoding="UTF-8", width=device-width
  /(?<![\p{L}\d_$])(?:(?:public|private|protected|static|final|const|abstract|readonly|volatile|unsigned|signed)\s+)*(?:int|float|char|double|long|short|void|boolean|String)(?:\[\])*(?:\s+\*{0,2}|\s*\*{1,2}\s*)[A-Za-z_]\w*(?:\[\])*(?:\s*,\s*\*{0,2}[A-Za-z_]\w*(?:\[\])*)*(?:\s*=\s*(?:new\s+\w+(?:\[[^\]]*\]|\([^)]*\))|\{[^}\n¿¡]{0,80}\}|[^;¿¡\n]{1,60}))?;/gu, // int *a,b; private static int i = 3;
  /(?<![\p{L}\d_$])[A-Z][A-Za-z0-9_]*(?:<[^>\n¿¡]{1,40}>)?\s+[A-Za-z_$]\w*\s*=\s*new\s+[A-Z][A-Za-z0-9_]*(?:<[^>\n¿¡]{0,40}>)?(?:\[[^\]]*\]|\([^)\n]*\));/gu, // Perro miPerro = new Caniche();
  /(?<![\p{L}\d_$])(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*(?:\{[^}\n¿¡]{0,120}\}|\[[^\]\n¿¡]{0,120}\]|[^;¿¡\n]{1,80});/gu, // const x = ...;
  /(?<![\p{L}\d_$])[a-z][a-z0-9]*(?:_[a-z0-9]+)+(?![\p{L}\d_$])/gu,                        // snake_case
  /(?<![\p{L}\d_$])(?!(?:macOS|iOS|iPadOS|iPhone|iPad|iCloud|iMac|tvOS|watchOS|visionOS|openSUSE|eDNI|eIDAS|iTunes|eBay)\b)[a-z]{2,}(?:[A-Z][a-z0-9]+)+(?![\p{L}\d_$])/gu, // camelCase
  /(?:\bxmlns:[\w.-]+\s*=\s*["'][^"']+["']|(?<![\w.-])(?:xs|xsd|xsi):[A-Za-z_][\w.-]*)/g, // espacios de nombre y XML Schema
  /(?<![\p{L}\d_$])[a-z]\s+(?:XNOR|NAND|XOR|NOR|AND|OR)\s+[a-z]\s*=\s*\d(?![\p{L}\d_$])/gu,        // a XOR b = 1
  /(?<![\p{L}\d_$])@(?!Firma\b|GEO\b)(?:[A-Z][\w$]*|interface\b)(?![\p{L}\d_áéíóúñÁÉÍÓÚÑ])(?:\s*\([^()]*\))?/gu, // anotaciones Java (sin @Firma/@GEO ni texto español)
  /(?<![\p{L}\d_$])[A-Za-z_$][\w$]{0,2}\s*\^\s*[A-Za-z_$][\w$]{0,2}(?![\p{L}\d_$])/gu,      // XOR entre variables x ^ y, a^b (sin potencias numéricas)
];
const noEsLlamada = /^(?:\d|[A-Z]{1,2}\(|[OΘΩ]\([^()]*\)$|[A-Za-zÁÉÍÓÚáéíóúñÑ]+\((?:s|es|a|o|as|os)\)$)/iu;
const PROSA_EN_LLAMADA = /\b(?:clave\s+(?:primaria|ajena|candidata|foránea)|de\s+tipo|según|entre|desde|hasta|solo\s+(?:lectura|escritura))\b|[áéíóúñ¿¡]/iu;
const LANGUAGE_PLUS_RE = /^[("«']?(?:(?:C\/)?C\+\+|Dev-C\+\+|Haskell\+\+)[)"»'.,;:]*$/;
const FLAG_RE_INDEX = 8;
const CALL_RE_INDEX = 9;
const OP_RE_INDEX = 12;
const CSS_SELECTOR_TAIL_RE = /(?:(?:^|[\s,+~>])(?:\*|#[\w-]+|\.[a-zA-Z][\w-]*|(?:html|body|div|p|span|a|h[1-6]|tr|td|th|thead|tbody|table|ul|ol|li|input|button|select|textarea|label|form|img|section|header|footer|nav|article|main|aside|pre|code|em|strong|small)(?:\[[^\]\n]+\]|:{1,2}[\w-]+(?:\([^)\n]+\))?)*))+$/i;

function cliCommandRanges(text: string): Span[] {
  const ranges: Span[] = [];
  CMD_PREFIX_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CMD_PREFIX_RE.exec(text))) {
    const start = match.index;
    let end = start + match[0].length;
    const baseCmd = match[0].trim().split(/\s+/)[0].toLowerCase();
    let cursor = end;
    let lastAcceptedToken = '';
    while (cursor < text.length) {
      const ws = /^\s+/.exec(text.slice(cursor));
      if (!ws) break;
      const afterWs = cursor + ws[0].length;
      if (afterWs >= text.length) break;
      // Extraer el siguiente token respetando comillas y paréntesis cerrados
      const rest = text.slice(afterWs);
      const tokenMatch = /^(?:"(?:[^"\n]|\\")*"|'(?:[^'\n]|\\')*'|[^\s,;?!¿¡)]+)/.exec(rest);
      if (!tokenMatch) break;
      let token = tokenMatch[0];
      // Quitar puntuación final o comilla de cierre externa pegada tras el último argumento («"passwd ... anabel",»)
      while (token.length > 1 && /[.,;:"']$/.test(token) && !/^["']/.test(token)) token = token.slice(0, -1);
      if (!token) break;
      // Cortar en delimitadores de cierre o prosa en español
      if (/^[¿¡.,;:!?)]/.test(token)) break;
      const inQuotes = /^["']/.test(token);
      if (!inQuotes && CLI_PROSE_STOP.test(token)) break;
      const isArgLike = CLI_ARG_PART.test(token);
      const followsFlag = /^--?[A-Za-z][\w-]*$/.test(lastAcceptedToken);
      const followsPipe = lastAcceptedToken === '|' || lastAcceptedToken === '<' || lastAcceptedToken === '>';
      const isSimpleTarget = /^[a-zA-Z_][\w./*-]{0,30}$/.test(token) && !/[áéíóúñÁÉÍÓÚÑ]/.test(token);
      if (isArgLike || followsFlag || followsPipe || (isSimpleTarget && (baseCmd === 'git' || baseCmd === 'docker' || baseCmd === 'kubectl' || baseCmd === 'net' || /^(?:chmod|chown|chgrp|mkdir|rmdir|grep|ln|passwd|mysql|rpm|ssh|scp|ping|ifconfig|ipconfig|systemctl|apt-get)$/.test(baseCmd) && lastAcceptedToken !== ''))) {
        end = afterWs + token.length;
        cursor = end;
        lastAcceptedToken = token;
        continue;
      }
      break;
    }
    ranges.push([start, end]);
    CMD_PREFIX_RE.lastIndex = Math.max(end, start + 1);
  }
  return ranges;
}

function balancedBraceRanges(text: string): Span[] {
  const ranges: Span[] = [];
  let depth = 0;
  let openIndex = -1;
  for (let index = 0; index < text.length; index++) {
    const ch = text[index];
    if (ch === '{') {
      if (depth === 0) openIndex = index;
      depth++;
    } else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0 && openIndex >= 0) {
        const closeIndex = index;
        const body = text.slice(openIndex + 1, closeIndex);
        // Hallar el inicio de sentencia respetando «;» dentro de paréntesis (p. ej. for (int i=0; i<3; i++))
        let prefixStart = 0;
        let parenDepth = 0;
        for (let back = openIndex - 1; back >= 0; back--) {
          const bch = text[back];
          if (bch === ')') parenDepth++;
          else if (bch === '(' && parenDepth > 0) parenDepth--;
          else if (parenDepth === 0) {
            if (bch === '\n' || bch === '}' || bch === ';' || bch === '¿' || bch === '¡') {
              prefixStart = back + 1;
              break;
            }
            if ((bch === '.' || bch === '?' || bch === '!' || bch === ':') && back + 1 < openIndex && /\s/.test(text[back + 1])) {
              prefixStart = back + 2;
              break;
            }
          }
        }
        const prefix = text.slice(prefixStart, openIndex);
        if (!/[¿¡]/.test(prefix) && !/[¿¡]/.test(body)) {
          let end = closeIndex + 1;
          if (text[end] === ';') end++;
          const looksLikeCssBody = /^\s*(?:…|\.\.\.|[a-zA-Z-]+\s*:\s*[^;{}]+(?:\s*;|\s*$))/.test(body);
          const trimmedRightPrefix = prefix.replace(/\s+$/, '');
          const cssSelectorMatch = looksLikeCssBody ? CSS_SELECTOR_TAIL_RE.exec(trimmedRightPrefix) : null;
          if (cssSelectorMatch) {
            const selectorText = cssSelectorMatch[0].replace(/^\s+/, '');
            const selectorStart = prefixStart + cssSelectorMatch.index + (cssSelectorMatch[0].length - selectorText.length);
            ranges.push([selectorStart, end]);
          } else {
            const kwMatch = /\b(?:const|let|var|function|public|private|protected|static|final|abstract|class|interface|struct|enum|namespace|void|int|float|double|char|long|short|boolean|String|for|while|if|else|switch|try|catch|finally|def|echo|print)\b|(?<![:-])[A-Za-z_$][\w$]*\([^()]*\)\s*$/.exec(prefix);
            if (kwMatch) ranges.push([prefixStart + kwMatch.index, end]);
          }
        }
        openIndex = -1;
      }
    }
  }
  return ranges;
}

function rangosCodigo(text: string): Span[] {
  const ranges: Span[] = [];
  const urlRanges: Span[] = [...text.matchAll(/\bhttps?:\/\/[^\s<>"']+/giu)].map(url => [url.index!, url.index! + url[0].length]);
  const intersectsUrl = (start: number, end: number) => urlRanges.some(([urlStart, urlEnd]) => start < urlEnd && end > urlStart);
  const cliContext = CLI_CONTEXT_RE.test(text);
  const signProfileContext = SIGN_PROFILE_CONTEXT_RE.test(text);

  // sentencias SQL completas: desde la palabra inicial hasta «END;» (si es procedimiento), cierre «)» de subconsulta, «;», frontera de frase o final del texto
  SQL_START.lastIndex = 0; let match: RegExpExecArray | null;
  while ((match = SQL_START.exec(text))) {
    const statementStart = match.index; let statementEnd = text.length;
    const isRoutine = /^CREATE\s+(?:OR\s+REPLACE\s+)?(?:PROCEDURE|FUNCTION|TRIGGER)\b/i.test(match[0]);
    const endMatch = isRoutine ? /\bEND\s*;/i.exec(text.slice(statementStart)) : null;
    if (endMatch) statementEnd = statementStart + endMatch.index + endMatch[0].length;
    else {
      const semicolonIndex = text.indexOf(';', statementStart);
      if (semicolonIndex >= 0) statementEnd = semicolonIndex + 1;
    }
    // Si la consulta empieza inmediatamente tras «(», no escapar del paréntesis que la cierra
    if (statementStart > 0 && text[statementStart - 1] === '(') {
      let depth = 1;
      for (let scan = statementStart; scan < statementEnd; scan++) {
        if (text[scan] === '(') depth++;
        else if (text[scan] === ')') {
          depth--;
          if (depth === 0) { statementEnd = scan; break; }
        }
      }
    }
    // Si la consulta empieza inmediatamente tras «"», ««» o «“», no escapar de la comilla que la cierra
    if (statementStart > 0 && (text[statementStart - 1] === '"' || text[statementStart - 1] === '«' || text[statementStart - 1] === '“')) {
      const closeQuote = text[statementStart - 1] === '«' ? '»' : text[statementStart - 1] === '“' ? '”' : '"';
      const quoteEnd = text.indexOf(closeQuote, statementStart);
      if (quoteEnd >= 0 && quoteEnd < statementEnd) statementEnd = quoteEnd;
    }
    const sentenceBoundary = /(?<!\.)\.\s+(?=[¿¡A-ZÁÉÍÓÚÑ])|[?!]\s|\?$|¿|,\s+[a-z]\s+y\s+[a-z]\s+(?:son|representan)\b|\s+(?:y\s+además|se\s+(?:debe|puede)|para\s+(?:obtener|indicar)|permite\s+)/g; sentenceBoundary.lastIndex = statementStart; const boundaryMatch = sentenceBoundary.exec(text);
    if (boundaryMatch && boundaryMatch.index < statementEnd) statementEnd = boundaryMatch.index;
    let trimmedStatementEnd = statementEnd;
    while (trimmedStatementEnd > statementStart && /\s/.test(text[trimmedStatementEnd - 1])) trimmedStatementEnd--;
    if (trimmedStatementEnd > statementStart && text[trimmedStatementEnd - 1] === '.' && text[trimmedStatementEnd - 2] !== '.') trimmedStatementEnd--;
    while (trimmedStatementEnd > statementStart && /\s/.test(text[trimmedStatementEnd - 1])) trimmedStatementEnd--;
    if (trimmedStatementEnd > statementStart + 6 && !intersectsUrl(statementStart, trimmedStatementEnd) && sqlCompleta(text.slice(statementStart, trimmedStatementEnd))) { ranges.push([statementStart, trimmedStatementEnd]); SQL_START.lastIndex = Math.max(trimmedStatementEnd, statementStart + 1); }
  }
  for (const [cmdStart, cmdEnd] of cliCommandRanges(text)) {
    if (!intersectsUrl(cmdStart, cmdEnd)) ranges.push([cmdStart, cmdEnd]);
  }
  CODE_RES.forEach((re, reIndex) => {
    re.lastIndex = 0;
    while ((match = re.exec(text))) {
      if (match[0] === '') { re.lastIndex++; continue; }
      const matchStart = match.index;
      let matchEnd = matchStart + match[0].length;
      if (reIndex === FLAG_RE_INDEX) {
        const flag = match[0];
        if (/^-[A-Z]{2,}$/.test(flag)) continue;
        if (/^-[A-Z]$/.test(flag) && (!cliContext || signProfileContext)) continue;
      }
      if (reIndex === CALL_RE_INDEX) {
        if (noEsLlamada.test(match[0]) || PROSA_EN_LLAMADA.test(match[0])) continue;
      }
      if (reIndex === OP_RE_INDEX && LANGUAGE_PLUS_RE.test(match[0])) continue;
      // no marcar paréntesis finales de frase: «cuando (a)» no es una llamada, pero sí «f(a)»
      while (matchEnd > matchStart && /[.,;:]$/.test(text.slice(matchStart, matchEnd)) && !/[)}\]]$/.test(text.slice(matchStart, matchEnd - 1))) matchEnd--;
      if (matchEnd > matchStart && !intersectsUrl(matchStart, matchEnd)) ranges.push([matchStart, matchEnd]);
    }
  });
  for (const [braceStart, braceEnd] of balancedBraceRanges(text)) {
    if (!intersectsUrl(braceStart, braceEnd)) ranges.push([braceStart, braceEnd]);
  }
  while ((match = SQL_WORDS.exec(text))) if (!intersectsUrl(match.index, match.index + match[0].length)) ranges.push([match.index, match.index + match[0].length]);
  ranges.sort((leftRange, rightRange) => leftRange[0] - rightRange[0] || rightRange[1] - leftRange[1]);
  const mergedRanges: Span[] = [];
  for (const [rangeStart, rangeEnd] of ranges) { const previousRange = mergedRanges[mergedRanges.length - 1]; if (previousRange && rangeStart <= previousRange[1]) previousRange[1] = Math.max(previousRange[1], rangeEnd); else mergedRanges.push([rangeStart, rangeEnd]); }
  // «;» pegado al final de una sentencia forma parte del código
  for (const range of mergedRanges) if (text[range[1]] === ';') range[1]++;
  // fragmentos de código separados solo por «,», «;» o por un identificador/operador entre ellos («a=10,b; b=a++;») son un único bloque
  const GAP = /^\s+$|^\s*(?:(?:[,;.]|::|->|=>|\^|&&|\|\||[?:%+\-*/]=?)\s*)+(?:[A-Za-z_]\w{0,15}\s*(?:(?:[,;.]|::|->|=>|\^|&&|\|\||[?:%+\-*/]=?)\s*)+)?$/;
  const combinedRanges: Span[] = [];
  for (const currentRange of mergedRanges) { const previousRange = combinedRanges[combinedRanges.length - 1]; if (previousRange && currentRange[0] >= previousRange[1] && GAP.test(text.slice(previousRange[1], currentRange[0]))) previousRange[1] = currentRange[1]; else combinedRanges.push([...currentRange]); }
  return combinedRanges;
}
const codeInner = (h: string) => h.replace(SQL_KW_RE, '<b class="sk">$1</b>');
function richCitationMarkup(text: string, emphasis: Span | null, escapeHtml: (value: unknown) => string): string {
  const codeRanges = rangosCodigo(text);
  const boundaries = new Set([0, text.length]);
  for (const [start, end] of codeRanges) { boundaries.add(start); boundaries.add(end); }
  if (emphasis) { boundaries.add(emphasis[0]); boundaries.add(emphasis[1]); }
  const points = [...boundaries].sort((left, right) => left - right);
  const isInside = (ranges: Span[], index: number) => ranges.some(([start, end]) => index >= start && index < end);
  let html = '';
  for (let index = 0; index < points.length - 1; index++) {
    const start = points[index], end = points[index + 1];
    if (start === end) continue;
    const isCode = isInside(codeRanges, start);
    let content = escapeHtml(text.slice(start, end));
    if (isCode) content = codeInner(content);
    if (emphasis && start >= emphasis[0] && start < emphasis[1]) content = `<b class="hl">${content}</b>`;
    html += isCode ? `<code class="cd">${content}</code>` : content;
  }
  return html.replace(/<\/code><code class="cd">/g, '');
}
// Un texto corto que es todo código (p. ej. una opción «((a>b) and (a<d))», «GRANT.», «MODIFY TABLE t ADD (x INT)»)
// se pinta como un único bloque, en vez de trocearlo según qué fragmentos reconozca cada regla.
const PROSA = /[áéíóúñ¿¡]|(?<![\p{L}\d_])(?:de|la|el|los|las|un|una|que|en|se|por|para|con|del|al|es|son|no|su|sus|lo|como|más|sin|si|entre|cuando)(?![\p{L}\d_])|(?:^|\s)(?:y|o)(?:\s|$)/iu;
const SQLISH = /(?<![\p{L}\d_])(?:SELECT|FROM|WHERE|TABLE|COLUMN|ADD|MODIFY|ALTER|CREATE|DROP|INSERT|INTO|VALUES|UPDATE|SET|DELETE|GRANT|REVOKE|ROLLBACK|COMMIT|SAVEPOINT|TRUNCATE|INDEX|VIEW|CONSTRAINT|PRIMARY|KEY|ORDER|GROUP|BY|JOIN|HAVING|DISTINCT|UNION)(?![\p{L}\d_])/gu;
const ETIQUETA = /<\/?[A-Za-z][^<>]*>|<\?xml\b[\s\S]*?\?>/gi;
export function todoCodigo(text: unknown): boolean {
  const textValue = String(text ?? '').trim().replace(/\.$/, '');
  if (!textValue || !/[A-Za-z]/.test(textValue)) return false;
  // Documentos XML completos o casi completos (puede contener texto con tildes dentro de sus etiquetas, ej. «Juan Pérez»)
  if (/^<\?xml\b/i.test(textValue) && textValue.length <= 260 && !/[¿¡]/.test(textValue) && /<[A-Za-z][^<>]*>/.test(textValue)) return true;
  // Sentencias SQL completas (pueden superar 160 caracteres, usar alias de 1 letra como «o» o tildes en literales/identificadores)
  if (textValue.length <= 360 && !/[¿¡]/.test(textValue) && /^(?:SELECT\s|INSERT\s+(?:INTO|TO)\s|UPDATE\s+[\p{L}_][\p{L}\d_.]*(?:\s+(?:AS\s+)?[\p{L}_][\p{L}\d_]*)?\s+SET\b|DELETE\s+FROM\s|CREATE\s+(?:OR\s+REPLACE\s+)?(?:UNIQUE\s+)?(?:TABLE|VIEW|INDEX|DATABASE|SCHEMA|PROCEDURE|FUNCTION|TRIGGER)\s|ALTER\s+(?:TABLE|VIEW|DATABASE|SCHEMA)\s|DROP\s+(?:TABLE|VIEW|INDEX|DATABASE|SCHEMA|PROCEDURE|FUNCTION|TRIGGER)\s|TRUNCATE\s+TABLE\s|GRANT\s|REVOKE\s)/iu.test(textValue) && sqlCompleta(textValue)) {
    const sinCadenas = textValue.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"/g, "''");
    const tieneProsaTrasPuntoYComa = /;\s*\S/.test(sinCadenas) && !/\bBEGIN\b[\s\S]*\bEND\s*;?$/i.test(sinCadenas);
    const tieneProsaSql = /\s+(?:es|son|se|permite|indica|devuelve|para\s+(?:obtener|indicar)|y\s+además|porque|cuando|donde|mediante)\s+/i.test(sinCadenas);
    if (!tieneProsaTrasPuntoYComa && !tieneProsaSql) return true;
  }
  if (textValue.length > 160 || PROSA.test(textValue)) return false;
  if (/^[A-Z]+$/.test(textValue)) return (textValue.match(SQLISH) || []).length === 1; // «GRANT», «ROLLBACK»
  const sinEtiquetas = textValue.replace(ETIQUETA, ' ');
  if (/[={}\[\]<>]|&&|\|\|/.test(sinEtiquetas)) return true;
  // «;» solo cuenta si no separa frases con palabras en mayúscula inicial («I Plan 2012-2014; II Plan 2014-2016»)
  if (/;/.test(textValue) && (textValue.match(/(?<![\p{L}\d_])[A-Z][a-z]{2,}(?![\p{L}\d_])/gu) || []).length < 2) return true;
  // varias palabras SQL, empezando por una de ellas o en mayúsculas («Permite ejecutar SELECT … FROM DUAL» es prosa)
  if ((textValue.match(SQLISH) || []).length >= 2 && /^[^A-Za-z]*[A-Z]{2,}(?![a-z])/.test(textValue)) return true;
  // solo etiquetas: «<footer>», «<CRLF>#<CRLF>»; con texto alrededor («Solo obligatorio <html>») se marca solo la etiqueta
  return sinEtiquetas !== textValue && !/[A-Za-z]{3,}/.test(sinEtiquetas);
}
// Texto → HTML seguro: escapa todo, pone en tipografía de código lo que lo parece y (opcional) resalta las palabras clave de lectura.
export function richHtml(text: unknown, highlightKeywords = false): string {
  const textValue = String(text ?? '');
  const opening = /^[ \t]{0,3}```([A-Za-z0-9_#+.-]*)[ \t]*\r?\n/gm;
  const closing = /^[ \t]{0,3}```[ \t]*(?:\r?\n|$)/gm;
  let html = '', cursor = 0;
  let fence: RegExpExecArray | null;
  while ((fence = opening.exec(textValue)) !== null) {
    const bodyStart = opening.lastIndex;
    closing.lastIndex = bodyStart;
    const end = closing.exec(textValue);
    // Do not repeatedly rescan the suffix when an opening has no closing line.
    if (!end) break;
    html += inlineRichHtml(textValue.slice(cursor, fence.index), highlightKeywords);
    const language = fence[1] ? ` data-language="${esc(fence[1].toLowerCase())}"` : '';
    html += `<pre class="code-sample"><code class="cd blk"${language}>${esc(textValue.slice(bodyStart, end.index))}</code></pre>`;
    cursor = closing.lastIndex;
    opening.lastIndex = cursor;
  }
  return html + inlineRichHtml(textValue.slice(cursor), highlightKeywords);
}

/** Existing prose/inline-code behavior is retained outside complete code fences. */
function inlineRichHtml(text: unknown, highlightKeywords: boolean): string {
  const textValue = String(text ?? '');
  const inlineCode = /(?<!`)`([^`\r\n]+)`(?!`)/g;
  if (inlineCode.test(textValue)) {
    inlineCode.lastIndex = 0;
    let html = '', cursor = 0, tick: RegExpExecArray | null;
    while ((tick = inlineCode.exec(textValue)) !== null) {
      if (tick.index > cursor) html += inlineSegmentsHtml(textValue.slice(cursor, tick.index), highlightKeywords);
      html += `<code class="cd">${codeInner(esc(tick[1]))}</code>`;
      cursor = tick.index + tick[0].length;
    }
    if (cursor < textValue.length) html += inlineSegmentsHtml(textValue.slice(cursor), highlightKeywords);
    return html;
  }
  if (todoCodigo(textValue)) { const match = /^(\s*)([\s\S]*?)(\.?\s*)$/.exec(textValue)!; const blockClass = (/\n/.test(match[2]) || (/\s/.test(match[2]) && match[2].length > 18)) ? ' blk' : ''; return esc(match[1]) + '<code class="cd' + blockClass + '">' + codeInner(esc(match[2] + (blockClass ? match[3] : ''))) + '</code>' + (blockClass ? '' : esc(match[3])); }
  return inlineSegmentsHtml(textValue, highlightKeywords);
}

function inlineSegmentsHtml(textValue: string, highlightKeywords: boolean): string {
  const codeRanges = rangosCodigo(textValue), keywordRanges = highlightKeywords ? claveSpans(textValue).filter(([keywordStart, keywordEnd]) => !codeRanges.some(([codeStart, codeEnd]) => keywordStart < codeEnd && codeStart < keywordEnd)) : [];
  const boundaries = new Set([0, textValue.length]);
  for (const [rangeStart, rangeEnd] of codeRanges) { boundaries.add(rangeStart); boundaries.add(rangeEnd); }
  for (const [rangeStart, rangeEnd] of keywordRanges) { boundaries.add(rangeStart); boundaries.add(rangeEnd); }
  const boundaryPoints = [...boundaries].sort((leftIndex, rightIndex) => leftIndex - rightIndex); let html = '';
  const isWithinRange = (ranges: Span[], offset: number) => ranges.some(([rangeStart, rangeEnd]) => offset >= rangeStart && offset < rangeEnd);
  for (let boundaryIndex = 0; boundaryIndex < boundaryPoints.length - 1; boundaryIndex++) {
    const segmentStart = boundaryPoints[boundaryIndex], segmentEnd = boundaryPoints[boundaryIndex + 1]; if (segmentStart === segmentEnd) continue;
    const rawSegment = textValue.slice(segmentStart, segmentEnd);
    const segmentHtml = esc(rawSegment);
    if (isWithinRange(codeRanges, segmentStart)) html += `<code class="cd${rawSegment.includes('\n') ? ' blk' : ''}">` + codeInner(segmentHtml) + '</code>';
    else if (isWithinRange(keywordRanges, segmentStart)) html += '<mark class="kw">' + segmentHtml + '</mark>';
    else html += segmentHtml;
  }
  return html.replace(/<\/code><code class="cd">/g, '');
}

