// Sample data: the people, papers, notes and conversations here are made up, apart from published
// works used with their public details only (see tests/README.md). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { detectFormat, latexToText, parseReferenceFile, recordsToReferences } from "../src/literature/importFormats.js";

const read = (format, text) => recordsToReferences(parseReferenceFile(format, text));

const RIS = `TY  - JOUR
TI  - Personal Values Across Cultures
AU  - Sagiv, Lilach
AU  - Schwartz, Shalom H.
T2  - Annual Review of Psychology
DA  - 2022/01/04/
PY  - 2022
DO  - https://doi.org/10.1146/annurev-psych-020821-125100
VL  - 73
SP  - 517
EP  - 546
SN  - 0066-4308
AB  - Values are abstract goals
  that guide behavior.
KW  - values
KW  - culture
ER  - 

TY  - CHAP
TI  - Attitude structure and function
AU  - Eagly, Alice H.
A2  - Gilbert, Daniel T.
A2  - Fiske, Susan T.
T2  - The handbook of social psychology
CY  - Boston
PB  - McGraw-Hill
PY  - 1998
SP  - 269
EP  - 322
ET  - 4
VL  - 1
SN  - 978-0-19-521376-8
ER  - 

TY  - COMP
TI  - lavaan
AU  - Rosseel, Yves
PY  - 2023
ET  - 0.6-17
UR  - https://CRAN.R-project.org/package=lavaan
ER  - 

TY  - HEAR
TI  - Something odd
PY  - 2001
ER  - 
`;

test("RIS from Zotero or EndNote: journal articles, chapters, software", () => {
  const [article, chapter, software, odd] = read("ris", RIS);
  assert.deepEqual(article.data, {
    type: "article-journal", title: "Personal Values Across Cultures", authors: ["Sagiv, Lilach", "Schwartz, Shalom H."],
    year: 2022, "container-title": "Annual Review of Psychology", volume: "73", pages: "517-546", doi: "10.1146/annurev-psych-020821-125100", issn: "0066-4308"
  });
  assert.equal(article.abstract, "Values are abstract goals that guide behavior.", "wrapped lines continue the tag");
  assert.deepEqual(article.keywords, ["values", "culture"]);
  assert.deepEqual(chapter.data, {
    type: "chapter", title: "Attitude structure and function", authors: ["Eagly, Alice H."], editors: ["Gilbert, Daniel T.", "Fiske, Susan T."],
    year: 1998, "container-title": "The handbook of social psychology", edition: "4", volume: "1", pages: "269-322",
    publisher: "McGraw-Hill", place: "Boston", isbn: "978-0-19-521376-8"
  });
  assert.deepEqual([software.data.type, software.data.version, software.data.url], ["software", "0.6-17", "https://CRAN.R-project.org/package=lavaan"]);
  assert.equal(odd.data.type, "document");
  assert.equal(odd.recognized, false);
  assert.equal(odd.sourceType, "HEAR");
});

const CNKI = `%0 Journal Article
%A 林晓雨
%A 张三
%+ 示例大学心理学院
%T “慢行”通勤更轻松吗?——步行时间的作用
%J 心理学报
%D 2023
%V 55
%N 3
%K 城市绿地;通勤;步行
%X 本研究考察了……
%P 1-12
%@ 0439-755X
%W CNKI

%0 Thesis
%A 李四
%T 大学生价值观研究
%I 华东师范大学
%D 2020
%9 博士
%W CNKI
`;

test("EndNote tagged files as CNKI exports them", () => {
  const [article, thesis] = read("enw", CNKI);
  assert.deepEqual(article.data, {
    type: "article-journal", title: "“慢行”通勤更轻松吗?——步行时间的作用", authors: ["林晓雨", "张三"],
    year: 2023, "container-title": "心理学报", volume: "55", issue: "3", pages: "1-12", issn: "0439-755X"
  });
  assert.deepEqual(article.keywords, ["城市绿地", "通勤", "步行"]);
  assert.equal(article.abstract, "本研究考察了……");
  assert.deepEqual(thesis.data, { type: "thesis", title: "大学生价值观研究", authors: ["李四"], year: 2020, genre: "博士", publisher: "华东师范大学" });
  assert.equal(detectFormat("CNKI-export.txt", CNKI), "enw", "a .txt export is recognized by its tags");
});

const BIB = `% exported by JabRef
@string{hsp = "The handbook of social psychology"}
@comment{ignored {entirely}}
@article{sagiv2022personal,
  title = {Personal Values across {Cultures}},
  author = {Sagiv, Lilach and Schwartz, Shalom H.},
  journal = {Annual Review of Psychology},
  year = 2022, volume = {73}, number = {1}, pages = {517--546},
  doi = {10.1146/annurev-psych-020821-125100},
  keywords = {values, culture},
  abstract = {Values \\& culture}
}
@incollection{eagly1998,
  author = "Alice H. Eagly and Shelly Chaiken",
  title = "Attitude structure and function",
  booktitle = hsp,
  editor = "Gilbert, D. T. and Fiske, S. T. and Lindzey, G.",
  publisher = "McGraw-Hill", address = {Boston}, year = 1998, edition = {4}, volume = 1, pages = {269--322}
}
@misc{lee2024,
  title = {Values in the Lab},
  author = {Lee, Julie A. and {R Core Team}},
  year = {2024}, eprint = {2401.01234}, archivePrefix = {arXiv}
}
@phdthesis{mueller2019,
  author = {M{\\"u}ller, J{\\"o}rg and John von Neumann},
  title = {\\"Uber Werte},
  school = {Universit\\"at Z\\"urich}, year = 2019, month = mar
}`;

test("BibTeX: braces, @string, LaTeX accents, organizations, arXiv", () => {
  const [article, chapter, preprint, thesis] = read("bibtex", BIB);
  assert.equal(article.key, "sagiv2022personal");
  assert.deepEqual(article.data, {
    type: "article-journal", title: "Personal Values across Cultures", authors: ["Sagiv, Lilach", "Schwartz, Shalom H."],
    year: 2022, "container-title": "Annual Review of Psychology", volume: "73", issue: "1", pages: "517-546", doi: "10.1146/annurev-psych-020821-125100"
  });
  assert.equal(article.abstract, "Values & culture");
  assert.deepEqual(article.keywords, ["values", "culture"]);
  assert.equal(chapter.data["container-title"], "The handbook of social psychology", "@string macros are expanded");
  assert.deepEqual(chapter.data.authors, ["Eagly, Alice H.", "Chaiken, Shelly"]);
  assert.deepEqual(chapter.data.editors, ["Gilbert, D. T.", "Fiske, S. T.", "Lindzey, G."]);
  assert.deepEqual([preprint.data.type, preprint.data.publisher, preprint.data.url], ["preprint", "arXiv", "https://arxiv.org/abs/2401.01234"]);
  assert.deepEqual(preprint.data.authors, ["Lee, Julie A.", "R Core Team"], "a braced name is an organization");
  assert.deepEqual(thesis.data, { type: "thesis", title: "Über Werte", authors: ["Müller, Jörg", "von Neumann, John"], year: 2019, genre: "PhD thesis", publisher: "Universität Zürich" });
  assert.equal(latexToText("Caf\\'{e} --- na\\\"ive \\emph{text} \\& more"), "Café — naïve text & more");
});

test("CSL-JSON from Zotero or Better BibTeX", () => {
  const json = JSON.stringify([
    { id: "http://zotero.org/users/1/items/ABC", "citation-key": "a2020x", type: "article-journal", title: "X", "container-title": "J", author: [{ family: "A", given: "B" }], issued: { "date-parts": [["2020"]] }, abstract: "abs", keyword: "k1, k2" },
    { id: "wvs6", type: "dataset", title: "WVS", version: "20180912", publisher: "JD Systems Institute", accessed: { "date-parts": [[2024, 5, 1]] } }
  ]);
  const [article, dataset] = read("csljson", json);
  assert.equal(article.key, "a2020x", "the citation key wins over Zotero's item URI");
  assert.deepEqual(article.data, { type: "article-journal", title: "X", authors: ["A, B"], year: 2020, "container-title": "J" });
  assert.deepEqual(article.keywords, ["k1", "k2"]);
  assert.deepEqual(dataset.data, { type: "dataset", title: "WVS", version: "20180912", publisher: "JD Systems Institute", accessed: "2024-05-01" });
  assert.throws(() => parseReferenceFile("csljson", "{oops"), /not valid JSON/);
});

const RARE_RIS = `TY  - DATA
TI  - The Values Project
AU  - Lee, Julie A.
PY  - 2020
PB  - Open Science Framework
ET  - 2
UR  - https://osf.io/w6uen/
DB  - OSF
AN  - w6uen
N1  - Registered on OSF
CR  - Schwartz, 1992, Adv Exp Soc Psychol
ER  - 

TY  - UNPB
TI  - Value change in adulthood
AU  - Lee, Julie A.
PY  - 2024
M3  - Manuscript in preparation
ER  - 

TY  - STAND
TI  - Quality management systems
AU  - International Organization for Standardization
PY  - 2015
M1  - ISO 9001:2015
ER  - 

TY  - VIDEO
TI  - The science of happiness
AU  - TED
DA  - 2019/03/05
M3  - Video
PB  - YouTube
ER  - 

TY  - CASE
TI  - Brown v. Board of Education
PY  - 1954
ER  - 
`;

test("RIS: data versions, archives, notes, and the rarer types", () => {
  const [dataset, manuscript, standard, video, legalCase] = read("ris", RARE_RIS);
  assert.deepEqual(dataset.data, {
    type: "dataset", title: "The Values Project", authors: ["Lee, Julie A."], year: 2020, version: "2", publisher: "Open Science Framework",
    url: "https://osf.io/w6uen/", archive: "OSF", "archive-location": "w6uen", extra: "Registered on OSF"
  });
  assert.deepEqual(dataset.ignored, ["CR"], "fields not read are named, not stored");
  assert.deepEqual([manuscript.data.type, manuscript.data.genre], ["manuscript", "Manuscript in preparation"]);
  assert.deepEqual([standard.data.type, standard.data.number], ["standard", "ISO 9001:2015"]);
  assert.deepEqual([video.data.type, video.data.genre, video.data.date, video.data.publisher], ["motion_picture", "Video", "2019-03-05", "YouTube"]);
  assert.deepEqual([legalCase.data.type, legalCase.recognized], ["document", false]);
});

test("fields a type has no place for go to Extra, so nothing read is lost", () => {
  const [article] = read("csljson", JSON.stringify([{ type: "article-journal", title: "X", "container-title": "J", medium: "Print", note: "From the file", "event-title": "APS", "custom-thing": "?" }]));
  assert.equal(article.data.extra, "From the file\nEvent: APS\nMedium: Print");
  assert.deepEqual(article.toExtra, ["Event", "Medium"]);
  assert.deepEqual(article.ignored, ["custom-thing"]);
  const [news] = read("ris", "TY  - NEWS\nTI  - N\nT2  - The Times\nVL  - 4\nPY  - 2023\nER  - \n");
  assert.equal(news.data.extra, "Volume: 4", "a newspaper has no volume");
  assert.equal(news.data.year, 2023);
});

test("BibTeX: links in howpublished, notes, identifiers, events and the rarer types", () => {
  const [web, talk, unpublished, standard, law] = read("bibtex", `
@misc{roe2021, author = {Roe, R.}, title = {A page}, howpublished = {\\url{https://example.org/page}}, year = {2021}, note = {Accessed 2021}}
@inproceedings{doe2022, author = {Doe, Jane}, title = {Talk}, booktitle = {Proceedings of X}, year = {2022}, eventtitle = {Annual Meeting}, venue = {Chicago, IL}, issn = {1234-5678}, owner = {me}, timestamp = {2024}}
@unpublished{lee2024, author = {Lee, Julie A.}, title = {Value change}, year = {2024}, type = {Manuscript submitted for publication}, institution = {University of Western Australia}}
@standard{iso2015, author = {{International Organization for Standardization}}, title = {Quality management systems}, number = {ISO 9001:2015}, year = {2015}}
@legislation{aca2010, title = {Patient Protection and Affordable Care Act}, number = {111-148}, year = {2010}}`);
  assert.deepEqual([web.data.type, web.data.url, web.data.extra], ["document", "https://example.org/page", "Accessed 2021"]);
  assert.equal(web.recognized, true, "@misc is Other on purpose");
  assert.deepEqual([talk.data.event, talk.data["event-place"], talk.data.extra], ["Annual Meeting", "Chicago, IL", "ISSN: 1234-5678"]);
  assert.deepEqual(talk.ignored, [], "owner and timestamp are the exporting program's, not the work's");
  assert.deepEqual([unpublished.data.type, unpublished.data.genre, unpublished.data.publisher], ["manuscript", "Manuscript submitted for publication", "University of Western Australia"]);
  assert.deepEqual([standard.data.type, standard.data.number, standard.data.authors], ["standard", "ISO 9001:2015", ["International Organization for Standardization"]]);
  assert.deepEqual([law.data.type, law.data.number], ["legislation", "111-148"]);
});

test("EndNote: notes, databases, call numbers and ISSNs", () => {
  const [film] = read("enw", "%0 Film or Broadcast\n%T The science of happiness\n%A TED\n%D 2019\n%9 Video\n%Z A note\n%~ YouTube archive\n%L ABC-1\n%Y Someone\n");
  assert.deepEqual([film.data.type, film.data.genre, film.data.extra, film.data.archive, film.data["archive-location"]], ["motion_picture", "Video", "A note\nArchive: YouTube archive\nLoc. in archive: ABC-1", undefined, undefined]);
  assert.deepEqual(film.toExtra, ["Archive", "Loc. in archive"], "a film keeps its archive in Extra");
  assert.deepEqual(film.ignored, ["%Y"]);
});

// Shaped like PubMed's "Save → PubMed" export; the ids are made up.
const NBIB = `PMID- 34665669
OWN - NLM
STAT- MEDLINE
DCOM- 20220201
IS  - 1545-2085 (Electronic)
IS  - 0066-4308 (Linking)
VI  - 73
DP  - 2022 Jan 4
TI  - Personal Values Across Cultures.
PG  - 517-46
LID - 10.1146/annurev-psych-020821-125100 [doi]
AB  - Values are abstract goals that guide behavior. This review
      looks at values across cultures.
FAU - Sagiv, Lilach
AU  - Sagiv L
AD  - Hebrew University of Jerusalem.
FAU - Schwartz, Shalom H
AU  - Schwartz SH
LA  - eng
GR  - 123/45/Israel Science Foundation
PT  - Journal Article
PT  - Review
PL  - United States
TA  - Annu Rev Psychol
JT  - Annual review of psychology
JID - 0372367
SB  - IM
MH  - Culture
MH  - Humans
MH  - *Social Values
OT  - culture
OT  - values
EDAT- 2021/10/20 06:00
PMC - PMC1234567
AID - 10.1146/annurev-psych-020821-125100 [doi]
PST - ppublish
SO  - Annu Rev Psychol. 2022 Jan 4;73:517-546.

PMID- 20301295
BTI - GeneReviews(R)
CTI - GeneReviews
TI  - Some Condition
FED - Adam, Margaret P
ED  - Adam MP
FAU - Doe, Jane
DP  - 1993
PB  - University of Washington, Seattle
PL  - Seattle (WA)
LA  - eng
PT  - Review
PT  - Book Chapter

PMID- 39000000
DP  - 2024 Mar 3
TI  - Values in the lab.
LID - 10.1101/2024.03.01.123456 [doi]
FAU - Lee, Julie A
LA  - eng
PT  - Preprint
JT  - bioRxiv : the preprint server for biology
`;

test("PubMed (MEDLINE): articles with PMID, PMCID, ISSN and MeSH, Bookshelf chapters, preprints", () => {
  assert.equal(detectFormat("pubmed-values-set.nbib", ""), "nbib");
  assert.equal(detectFormat("pubmed.txt", NBIB), "nbib", "a .txt export is recognized by its PMID line");
  const [article, chapter, preprint] = read("nbib", NBIB);
  assert.deepEqual(article.data, {
    type: "article-journal", title: "Personal Values Across Cultures", authors: ["Sagiv, Lilach", "Schwartz, Shalom H"], year: 2022,
    "container-title": "Annual review of psychology", volume: "73", pages: "517-546", doi: "10.1146/annurev-psych-020821-125100",
    issn: "0066-4308", pmid: "34665669", pmcid: "PMC1234567", language: "en"
  }, "full author names, the linking ISSN, the end page written out, the title without its final period");
  assert.equal(article.abstract, "Values are abstract goals that guide behavior. This review looks at values across cultures.");
  assert.deepEqual(article.keywords, ["culture", "values", "Culture", "Humans", "Social Values"], "the authors' keywords, then MeSH without the major-topic star");
  assert.deepEqual(article.ignored, ["GR"], "PubMed's bookkeeping and affiliations are not listed");
  assert.equal(article.recognized, true);
  assert.deepEqual([chapter.data.type, chapter.data["container-title"], chapter.data.editors, chapter.data.publisher, chapter.data.place, chapter.data.series],
    ["chapter", "GeneReviews(R)", ["Adam, Margaret P"], "University of Washington, Seattle", "Seattle (WA)", "GeneReviews"]);
  assert.deepEqual([preprint.data.type, preprint.data.publisher, preprint.data.doi], ["preprint", "bioRxiv : the preprint server for biology", "10.1101/2024.03.01.123456"]);
});

test("formats are recognized by extension or content", () => {
  assert.equal(detectFormat("refs.ris", ""), "ris");
  assert.equal(detectFormat("refs.bib", ""), "bibtex");
  assert.equal(detectFormat("refs.json", ""), "csljson");
  assert.equal(detectFormat("export.txt", "﻿TY  - JOUR\nER  - \n"), "ris");
  assert.equal(detectFormat("export.txt", "@article{a, title={x}}"), "bibtex");
  assert.equal(detectFormat("notes.txt", "just some text"), null);
});

test("duplicates: in the library by DOI, ISBN or title and year, and repeated in the file", async () => {
  const { findDuplicates } = await import("../src/literature/importFormats.js");
  const entries = [
    { citekey: "sagiv2022", doi: "10.1146/X", title: "Personal values across cultures", year: 2022 },
    { citekey: "lin2023", doi: "", title: "“慢行”通勤更轻松吗", year: 2023 }
  ];
  const references = [
    { data: { doi: "10.1146/x", title: "Anything", year: 2022 } },
    { data: { title: "\"慢行\"通勤更轻松吗", year: 2023 } },
    { data: { title: "New paper", year: 2024, isbn: "978-0-19-521376-8" } },
    { data: { title: "Other", year: 2020, isbn: "9780195213768" } }
  ];
  const result = findDuplicates(references, entries);
  assert.equal(result[0].existing.citekey, "sagiv2022", "DOIs compare without case");
  assert.equal(result[1].existing?.citekey, "lin2023", "titles compare without punctuation");
  assert.deepEqual([result[2].existing, result[2].repeats], [null, null]);
  assert.equal(result[3].repeats, 2, "the same ISBN twice in one file");
});
