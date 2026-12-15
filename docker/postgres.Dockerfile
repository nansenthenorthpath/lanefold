FROM node:22-alpine AS dictionary
RUN npm install --prefix /dict --no-audit --no-fund dictionary-uk@4.0.0

FROM postgres:19-alpine
COPY --from=dictionary /dict/node_modules/dictionary-uk/index.dic /usr/local/share/postgresql/tsearch_data/uk_ua.dict
COPY --from=dictionary /dict/node_modules/dictionary-uk/index.aff /usr/local/share/postgresql/tsearch_data/uk_ua.affix
