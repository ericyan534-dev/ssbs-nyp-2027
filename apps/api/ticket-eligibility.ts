// The outer query supplies order alias o. Group consecutive disabled ticket IDs
// so even a whole disabled package takes one range in the response.
export const disabledRanges = `(SELECT coalesce(json_agg(json_build_array(lo,hi) ORDER BY lo),'[]')
  FROM (SELECT min(id) AS lo,max(id) AS hi FROM (
    SELECT id,id-row_number() OVER (ORDER BY id) AS run
    FROM entries WHERE order_id=o.id AND NOT eligible
  ) numbered GROUP BY run) ranges)`;
