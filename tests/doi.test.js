// Sample data: made-up DOIs (10.5555 is the registry's test prefix). Tests are not shipped to users.
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanDoi, hasDoi } from "../src/literature/doi.js";

test("a DOI written as a link, with a prefix, encoded or with trailing punctuation becomes the bare DOI", () => {
  assert.equal(cleanDoi("10.5555/abc.123"), "10.5555/abc.123");
  assert.equal(cleanDoi("https://doi.org/10.5555/abc.123"), "10.5555/abc.123");
  assert.equal(cleanDoi("http://dx.doi.org/10.5555/abc.123."), "10.5555/abc.123");
  assert.equal(cleanDoi("doi:10.5555/abc.123"), "10.5555/abc.123");
  assert.equal(cleanDoi("10.5555%2Fabc.123"), "10.5555/abc.123");
  assert.equal(cleanDoi("(10.5555/abc.123)."), "10.5555/abc.123");
  assert.equal(cleanDoi("https://example.org/doi/pdf/10.5555/abc.123.pdf"), "10.5555/abc.123");
  assert.equal(cleanDoi("10.5555/abc.123 and more"), "10.5555/abc.123");
  // A DOI with a stray % that isn't URL encoding is kept as written.
  assert.equal(cleanDoi("10.5555/50%off"), "10.5555/50%off");
  assert.equal(cleanDoi("not a doi"), "");
  assert.equal(cleanDoi(undefined), "");
});

test("hasDoi tells whether text holds a DOI", () => {
  assert.equal(hasDoi("info:doi/10.5555/abc"), true);
  assert.equal(hasDoi("ISBN 978-0-00-000000-2"), false);
  assert.equal(hasDoi(null), false);
});
