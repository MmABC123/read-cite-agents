# Tests and their sample data

Run them with `npm test`. Tests are not part of the plugin people install: a community install gets only `main.js`, `manifest.json` and `styles.css`, and nothing in this folder is bundled into `main.js`.

## Where the sample data comes from

Nothing here comes from a real user's library, notes, highlights or AI conversations. Every reference, person, abstract, note and conversation in the tests is one of two kinds:

**Made up for the tests.** All the Chinese names and papers (林晓雨, 张华, 李明, 王伟, 张三, 李四, “慢行”通勤更轻松吗?, 示例大学学报…), Doe, Jane, "Me, Myself", "Nowhere Press", "University X", DOIs under `10.9999/`, `10.1146/x` and the like, and every abstract, highlight, note, chat message, collection and date-added. The three reference notes in `fixtures/items/` are made up too: `lin2023` entirely, `sagiv2022` and `schwartz2012` apart from their published metadata.

**Published works, used only with their public bibliographic details** (authors, title, journal, year, DOI), sometimes shortened or changed to test a case. Among them:

- Sagiv & Schwartz (2022), *Personal values across cultures*, Annual Review of Psychology
- Schwartz (2012), *An overview of the Schwartz theory of basic values*; Schwartz et al. (2012), *Refining the theory of basic individual values*; Schwartz (1992), *Universals in the content and structure of values*
- Bardi & Schwartz (2003); Bardi, Lee, Hofmann-Towfigh & Soutar (2009); Roccas et al. (2014); Elster et al. (2026)
- Lee et al. (2019), Assessment; Lee (2020), *The Values Project* (OSF)
- Todd & Tamir (2024), Nature Reviews Psychology
- Chirkov, Ryan, Kim & Kaplan (2003), Journal of Personality and Social Psychology
- Inglehart et al. (2014), *World Values Survey: Round Six*
- Eagly & Chaiken (1998) in *The handbook of social psychology*; Freud, *The interpretation of dreams* and its Chinese translation 释梦
- R Core Team, *R*; Rosseel, *lavaan*; the Patient Protection and Affordable Care Act; ISO 9001

The sample references a new citation style is checked with (`src/word/styleCheck.js`: Rivera, Okafor, Lindqvist, Hart, Moreau, Grant, 陈明, 刘佳, 王芳, *Journal of Sample Studies*, 示例学报, Example Press) are made up as well; they ship with the plugin.

When you add a test, use made-up people and papers, or a published work's public details only.
