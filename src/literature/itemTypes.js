// Reference types offered when creating or editing a reference, and the fields each one shows.
// Field keys are the flat frontmatter names (see literatureToCsl for the CSL mapping). `about` says
// what a field holds, for the reference editor's AI (aiReference.js).
//
// Like Zotero, a part of a larger work (a book chapter, a conference paper, an encyclopedia entry)
// stores everything about that work itself: book title, editors, edition, volume, publisher…
// Nothing is inherited from another reference, so every reference is complete on its own and
// cites the same anywhere. "New chapter in this book" copies a book's fields to start a chapter.
//
// As in Zotero, fields are shared across types and relabelled per type ("container-title" is the
// journal, the book title, the website…), a type shows only its own fields, and changing a
// reference's type removes the fields the new type doesn't have (the editor says which first).
// Types with a "date" (newspapers, talks…) keep "year" in step with it for citekeys and sorting.

export const ITEM_FIELDS = {
  title: { label: "Title", about: "The work's title with its subtitle, as the source writes it." },
  "short-title": { label: "Short title", hint: "The title shortened, for repeated citations", about: "A shortened title, only when the source gives one." },
  authors: { label: "Authors", list: true, hint: "One per line: Family, Given — Chinese names as written, e.g. 林晓雨", about: "The people or organizations who made the work: for a talk its presenters, for a video its creators or channel, for an interview the person interviewed." },
  editors: { label: "Editors", list: true, hint: "One per line", about: "The people who edited the work, or the book or volume it is part of." },
  translators: { label: "Translators", list: true, hint: "One per line", about: "The people who translated it." },
  year: { label: "Year", about: "The year of publication, four digits." },
  date: { label: "Date", hint: "YYYY-MM-DD or YYYY-MM; a range as 2024-05-23/2024-05-26", about: "The full date, for the types that have one (news, talks, videos, episodes, laws)." },
  "container-title": { label: "Journal", about: "The larger work it is part of: the journal, book, proceedings, newspaper, website, programme…" },
  volume: { label: "Volume", about: "The volume of the journal, book or code." },
  issue: { label: "Issue", about: "The issue of the journal or magazine." },
  pages: { label: "Pages", about: "The page range in the larger work (or a law's section)." },
  edition: { label: "Edition", hint: "4, or e.g. Rev. ed.", about: "The edition of a book: a number, or e.g. Rev. ed." },
  "volume-title": { label: "Volume title", hint: "When each volume has its own title", about: "The title of one volume of a multivolume work." },
  "number-of-volumes": { label: "Number of volumes", about: "How many volumes the work has." },
  series: { label: "Series", about: "The series the work belongs to." },
  "series-number": { label: "Series number", about: "Its number in that series." },
  "original-year": { label: "Original year", hint: "First published (reprints, translations)", about: "The year it was first published, for reprints and translations." },
  genre: { label: "Type", about: "What kind of work the citation calls it, as APA puts in brackets: the degree of a thesis, a talk's presentation type, a manuscript's status, a video's format…" },
  version: { label: "Version", hint: "e.g. 4.3.1 or 20180912", about: "The version or release of data, software or a standard." },
  event: { label: "Event", hint: "Conference or meeting name", about: "The conference or meeting it was presented at." },
  "event-place": { label: "Event place", hint: "City (and state or country)", about: "Where that event took place." },
  number: { label: "Report number", about: "The work's own number: a report, standard, public law or episode number." },
  publisher: { label: "Publisher", about: "The publisher, or the body that issued or distributes it (a thesis's university, a report's institution, a preprint's repository)." },
  place: { label: "Place", about: "The publisher's city." },
  doi: { label: "DOI", about: "The DOI, bare (10.xxxx/…)." },
  isbn: { label: "ISBN", about: "The ISBN of the book." },
  issn: { label: "ISSN", about: "The ISSN of the journal or periodical." },
  pmid: { label: "PMID", about: "The PubMed ID." },
  pmcid: { label: "PMCID", hint: "PMC1234567", about: "The PubMed Central ID (PMC…)." },
  url: { label: "URL", about: "The web address of the work itself." },
  accessed: { label: "Accessed", hint: "YYYY-MM-DD", about: "The date the user accessed it (YYYY-MM-DD), only when they say so or the source asks for one." },
  medium: { label: "Medium", hint: "e.g. Video, Audio podcast, DVD", about: "The format it is in, e.g. Video, Audio podcast, DVD." },
  archive: { label: "Archive", hint: "The archive, repository or database that holds it", about: "The archive, repository or database that holds the work when it is not the publisher (ProQuest Dissertations & Theses Global, an institutional repository)." },
  "archive-location": { label: "Loc. in archive", hint: "Call number, box, accession number…", about: "Its number or place in that archive: an order, call or accession number." },
  language: { label: "Language", hint: "en, zh …", about: "The language code: en, zh…" },
  // Anything no other field has room for, kept rather than dropped (Zotero's Extra).
  extra: { label: "Extra", multiline: true, hint: "Anything no other field has room for", about: "What the citation needs that no field of the type has room for, one \"Label: value\" per line." }
};

export const ITEM_TYPES = [
  {
    id: "article-journal",
    label: "Journal article",
    fields: ["title", "short-title", "authors", "year", "container-title", "volume", "issue", "pages", "doi", "issn", "pmid", "pmcid", "url", "language", "extra"]
  },
  {
    id: "book",
    label: "Book",
    fields: ["title", "authors", "editors", "translators", "year", "edition", "volume", "volume-title", "number-of-volumes", "series", "series-number", "publisher", "place", "isbn", "doi", "url", "original-year", "short-title", "language", "extra"]
  },
  {
    id: "chapter",
    label: "Book chapter",
    fields: ["title", "authors", "editors", "translators", "year", "container-title", "edition", "volume", "volume-title", "series", "series-number", "pages", "publisher", "place", "isbn", "doi", "url", "original-year", "short-title", "language", "extra"],
    labels: { "container-title": "Book title", editors: "Book editors" }
  },
  {
    id: "entry-encyclopedia",
    label: "Encyclopedia / dictionary entry",
    fields: ["title", "authors", "editors", "year", "container-title", "edition", "volume", "pages", "publisher", "place", "isbn", "doi", "url", "accessed", "language", "extra"],
    labels: { "container-title": "Encyclopedia / dictionary", authors: "Authors (or the organization, e.g. American Psychological Association)" }
  },
  {
    id: "thesis",
    label: "Thesis",
    fields: ["title", "authors", "year", "genre", "publisher", "place", "doi", "url", "archive", "archive-location", "language", "extra"],
    labels: { genre: "Degree (e.g. 博士学位论文)", publisher: "University", archive: "Archive (e.g. ProQuest Dissertations & Theses Global)", "archive-location": "Publication / order number" }
  },
  {
    id: "paper-conference",
    label: "Conference paper",
    fields: ["title", "authors", "editors", "year", "container-title", "volume", "series", "pages", "event", "event-place", "publisher", "place", "isbn", "doi", "url", "language", "extra"],
    labels: { "container-title": "Proceedings / conference" }
  },
  {
    id: "report",
    label: "Report",
    fields: ["title", "short-title", "authors", "year", "number", "series", "publisher", "place", "doi", "url", "archive", "archive-location", "language", "extra"],
    labels: { publisher: "Institution" }
  },
  {
    id: "dataset",
    label: "Dataset",
    fields: ["title", "authors", "editors", "year", "version", "publisher", "place", "doi", "url", "accessed", "archive", "archive-location", "language", "extra"],
    labels: { publisher: "Publisher / distributor", archive: "Archive (if not the publisher)" }
  },
  {
    id: "preprint",
    label: "Preprint",
    fields: ["title", "authors", "year", "publisher", "doi", "url", "accessed", "language", "extra"],
    labels: { publisher: "Repository (e.g. PsyArXiv)" }
  },
  {
    id: "software",
    label: "Software",
    fields: ["title", "authors", "year", "version", "publisher", "place", "doi", "url", "accessed", "language", "extra"],
    labels: { authors: "Authors (or the organization, e.g. R Core Team)" }
  },
  {
    id: "article-newspaper",
    label: "Newspaper article",
    fields: ["title", "authors", "date", "container-title", "pages", "place", "issn", "url", "accessed", "language", "extra"],
    labels: { "container-title": "Newspaper", place: "City" }
  },
  {
    id: "article-magazine",
    label: "Magazine article",
    fields: ["title", "authors", "date", "container-title", "volume", "issue", "pages", "issn", "url", "accessed", "language", "extra"],
    labels: { "container-title": "Magazine" }
  },
  {
    id: "speech",
    label: "Talk / poster",
    fields: ["title", "authors", "date", "genre", "event", "event-place", "url", "doi", "language", "extra"],
    labels: { genre: "Presentation type", authors: "Presenters" },
    hints: { genre: "Paper presentation, Poster presentation, Symposium, Keynote address" }
  },
  {
    id: "webpage",
    label: "Web page",
    fields: ["title", "authors", "year", "container-title", "url", "accessed", "language", "extra"],
    labels: { "container-title": "Website" }
  },
  {
    id: "manuscript",
    label: "Manuscript (unpublished)",
    fields: ["title", "authors", "year", "genre", "publisher", "place", "doi", "url", "archive", "archive-location", "language", "extra"],
    labels: { genre: "Status", publisher: "Institution (e.g. University of Western Australia)" },
    hints: { genre: "Unpublished manuscript, Manuscript submitted for publication, Manuscript in preparation" }
  },
  {
    id: "standard",
    label: "Standard",
    fields: ["title", "authors", "year", "number", "version", "publisher", "place", "doi", "url", "accessed", "language", "extra"],
    labels: { authors: "Authors (or the organization, e.g. International Organization for Standardization)", number: "Standard number (e.g. ISO 9001:2015)", publisher: "Issuing body" }
  },
  {
    id: "legislation",
    label: "Law / regulation",
    fields: ["title", "date", "number", "container-title", "volume", "pages", "publisher", "place", "url", "accessed", "language", "extra"],
    labels: { number: "Public law number (e.g. 111-148)", "container-title": "Code or gazette", volume: "Volume / title of the code", pages: "Section", publisher: "Issued by" }
  },
  {
    id: "motion_picture",
    label: "Film / video",
    fields: ["title", "authors", "date", "genre", "medium", "publisher", "place", "url", "accessed", "language", "extra"],
    labels: { authors: "Directors / creators (or the channel)", genre: "Format", publisher: "Studio / platform" },
    hints: { genre: "Film, Video, Webinar" }
  },
  {
    id: "broadcast",
    label: "Podcast / TV / radio episode",
    fields: ["title", "authors", "date", "genre", "container-title", "number", "medium", "publisher", "url", "accessed", "language", "extra"],
    labels: { authors: "Hosts / producers", genre: "Format", "container-title": "Programme", number: "Episode number", publisher: "Network / production company" },
    hints: { genre: "Audio podcast episode, TV series episode, Radio broadcast" }
  },
  {
    id: "interview",
    label: "Interview",
    fields: ["title", "authors", "date", "genre", "container-title", "medium", "publisher", "url", "archive", "archive-location", "accessed", "language", "extra"],
    labels: { authors: "Interviewees", genre: "Type (e.g. Interview transcript)", "container-title": "Published in" }
  },
  {
    id: "document",
    label: "Other",
    fields: ["title", "authors", "editors", "year", "container-title", "medium", "publisher", "place", "doi", "url", "archive", "archive-location", "language", "extra"],
    labels: { "container-title": "Published in" }
  }
];

export function itemTypeById(id) {
  return ITEM_TYPES.find((type) => type.id === id) || ITEM_TYPES[ITEM_TYPES.length - 1];
}

export function fieldLabel(type, field) {
  return type.labels?.[field] || ITEM_FIELDS[field]?.label || field;
}

export function fieldHint(type, field) {
  return type.hints?.[field] || ITEM_FIELDS[field]?.hint || "";
}

// "2024-05-23", "2024-05" or "2024-05-23/2024-05-26" → CSL date-parts; null when not a date.
export function parseDate(value) {
  const parts = String(value || "").trim().split("/").map((part) => part.trim().match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/));
  if (parts.length > 2 || parts.some((match) => !match)) return null;
  return parts.map((match) => match.slice(1).filter(Boolean).map(Number));
}

// A reference's fields restricted to what its type shows (plus the year a date implies), as saved
// when creating a reference: an imported record may carry fields the type has no place for.
export function fieldsForType(data) {
  const type = itemTypeById(data.type);
  const keep = new Set(["type", "citekey", "year", ...type.fields]);
  const result = Object.fromEntries(Object.entries(data).filter(([field]) => keep.has(field) || !(field in ITEM_FIELDS)));
  result.type = type.id;
  return withDateYear(result, type);
}

// Types with a date keep "year" in step with it.
export function withDateYear(data, type = itemTypeById(data.type)) {
  if (!type.fields.includes("date")) return data;
  const date = parseDate(data.date);
  if (date) data.year = date[0][0];
  return data;
}

// Fields a reference has values for that the given type doesn't show: removed when switching.
export function fieldsLostBy(data, typeId) {
  const type = itemTypeById(typeId);
  const kept = new Set([...type.fields, ...(type.fields.includes("date") ? ["year"] : [])]);
  return Object.keys(ITEM_FIELDS).filter((field) => !kept.has(field) && hasValue(data[field]));
}

function hasValue(value) {
  return Array.isArray(value) ? value.length > 0 : value !== undefined && value !== null && String(value).trim() !== "";
}

// The start of a new chapter in a book: the book's fields copied into chapter fields (like Zotero's
// "Create Book Section"). A book with editors is an edited volume, whose chapters have their own
// authors; a book with only authors is copied as a chapter by those authors.
export function chapterFromBook(book) {
  const copy = (field) => (Array.isArray(book[field]) ? [...book[field]] : book[field]);
  const edited = Array.isArray(book.editors) && book.editors.length > 0;
  const data = { type: "chapter", "container-title": book.title, authors: edited ? [] : copy("authors"), editors: copy("editors") };
  for (const field of ["translators", "year", "edition", "volume", "volume-title", "series", "series-number", "publisher", "place", "isbn", "language"]) {
    if (book[field] !== undefined && book[field] !== "") data[field] = copy(field);
  }
  return data;
}
