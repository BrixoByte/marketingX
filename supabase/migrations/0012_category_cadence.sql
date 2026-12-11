-- 0012: category-aware posting cadence
-- category decides cap policy; type is the post shape. format distinguishes original/thread/quote/reply.

alter table post_candidates
  add column category text check (category in ('build_in_public','resource_growth','community_engagement','education_value','authority_opinion'));

alter table drafts
  add column category text check (category in ('build_in_public','resource_growth','community_engagement','education_value','authority_opinion'));

alter table posts
  add column category text check (category in ('build_in_public','resource_growth','community_engagement','education_value','authority_opinion')),
  add column format text not null default 'original' check (format in ('original','thread','quote','reply'));

-- backfill from existing type data: spec mapping table
-- resource_drop -> resource_growth, question_poll -> community_engagement, everything else -> build_in_public
update post_candidates set category = case type
  when 'resource_drop' then 'resource_growth'
  when 'question_poll' then 'community_engagement'
  when 'skip' then null
  else 'build_in_public'
end where category is null;

update drafts d set category = c.category
from post_candidates c
where d.candidate_id = c.id and d.category is null;

update posts p set category = d.category
from drafts d
where p.draft_id = d.id and p.category is null;
