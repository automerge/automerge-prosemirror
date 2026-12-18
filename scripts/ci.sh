#! /usr/bin/env bash
set -e
npm run prettier
npm run lint
npm run typecheck
npm run mocha
npm run test:release
npx cypress run --component
