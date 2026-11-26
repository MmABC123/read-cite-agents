# Third-party notices

Read Cite + Agents is under the MIT License (see `LICENSE`). Its release files carry the third-party
software and data below; this notice is also embedded at the end of `main.js` and in `rca.mcpb`.

| Component | Where | License |
|---|---|---|
| citeproc-js 1.4.61, © 2009–2019 Frank Bennett | Word add-in (in `main.js`) | CPAL 1.0 or AGPL 3.0 (used under the CPAL 1.0) |
| CSL styles: APA 7th edition; GB/T 7714-2015 (author-date) | Word add-in (in `main.js`) | CC BY-SA 3.0 |
| CSL locales: en-US, zh-CN | Word add-in (in `main.js`) | CC BY-SA 3.0 |
| fflate, © Arjun Barrett | Word add-in (in `main.js`); `rca.mcpb` build | MIT |
| pinyin-pro, © 2022-present zh-lx | `main.js` | MIT |
| yaml, © Eemeli Aro | MCP server (in `main.js` and `rca.mcpb`) | ISC |

## citeproc-js

Source: <https://github.com/Juris-M/citeproc-js>. Carried unmodified, with its notice, in the Word
add-in's `vendor/citeproc.js`.

```text
Copyright (c) 2009-2019 Frank Bennett

This program is free software: you can redistribute it and/or modify it under EITHER

  * the terms of the Common Public Attribution License (CPAL) as published by the Open
    Source Initiative, either version 1 of the CPAL, or (at your option) any later version; OR

  * the terms of the GNU Affero General Public License (AGPL) as published by the Free
    Software Foundation, either version 3 of the AGPL, or (at your option) any later version.

This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY;
without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
See the GNU Affero General Public License for more details.

You should have received copies of the Common Public Attribution License and of the GNU
Affero General Public License along with this program. If not, see
<https://opensource.org/licenses/> or <http://www.gnu.org/licenses/> respectively.
```

## CSL styles and locales

From the Citation Style Language project (<https://citationstyles.org/>), licensed under the
Creative Commons Attribution-ShareAlike 3.0 License
(<https://creativecommons.org/licenses/by-sa/3.0/>). Each file keeps its own `<info>` block with
its authors and contributors.

- **APA Style 7th edition** (<http://www.zotero.org/styles/apa>), by Brenton M. Wiernik, Andrew
  Dunning and contributors. **Modified** for Read Cite + Agents: datasets are labelled
  "[Data set]" (APA Publication Manual 10.9). The modified style stays under CC BY-SA 3.0.
- **China National Standard GB/T 7714-2015 (author-date, 中文)**
  (<http://www.zotero.org/styles/china-national-standard-gb-t-7714-2015-author-date>), by 牛耕田,
  Zeping Lee and contributors.
- **Locale en-US** (<https://github.com/citation-style-language/locales>), by Andrew Dunning,
  Sebastian Karcher, Rintze M. Zelle, Denis Meier, Brenton M. Wiernik and contributors.
- **Locale zh-CN** (<https://github.com/citation-style-language/locales>), by rongls,
  sati-bodhi, Heromyth, Zeping Lee, 韩小土, 韩敏义 and contributors.

## fflate

Source: <https://github.com/101arrowz/fflate>

```text
MIT License

Copyright (c) 2026 Arjun Barrett

Permission is hereby granted, free of charge, to any person obtaining a copy of this software
and associated documentation files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## pinyin-pro

Source: <https://github.com/zh-lx/pinyin-pro>

```text
MIT License

Copyright (c) 2022-present zh-lx

Permission is hereby granted, free of charge, to any person obtaining a copy of this software
and associated documentation files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use, copy, modify, merge, publish,
distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or
substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## yaml

Source: <https://github.com/eemeli/yaml>

```text
Copyright Eemeli Aro <eemeli@gmail.com>

Permission to use, copy, modify, and/or distribute this software for any purpose with or
without fee is hereby granted, provided that the above copyright notice and this permission
notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS
SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL
THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT,
NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE
OF THIS SOFTWARE.
```
