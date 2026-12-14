'use strict';

const crypto = require('node:crypto');
const { canonical } = require('../audit');

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

module.exports = { sha256, canonical };
