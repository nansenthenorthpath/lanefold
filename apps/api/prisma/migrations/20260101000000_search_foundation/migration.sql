CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TEXT SEARCH DICTIONARY uk_hunspell (
  TEMPLATE = ispell,
  DictFile = uk_ua,
  AffFile = uk_ua
);

CREATE TEXT SEARCH CONFIGURATION lanefold_search (COPY = simple);

ALTER TEXT SEARCH CONFIGURATION lanefold_search
  ALTER MAPPING FOR asciiword, asciihword, hword_asciipart WITH english_stem;

ALTER TEXT SEARCH CONFIGURATION lanefold_search
  ALTER MAPPING FOR word, hword, hword_part WITH uk_hunspell, simple;
