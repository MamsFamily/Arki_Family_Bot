const { renderApprovedCalendar, APPROVED_ORDER } = require('./artwork');

// Included in the public-message signature to refresh existing publications.
const CALENDAR_STYLE = 'approved-artwork-only-2';

function renderCalendar(config, date = new Date()) {
  return renderApprovedCalendar(config, date);
}

module.exports = { renderCalendar, CALENDAR_STYLE, APPROVED_ORDER };
