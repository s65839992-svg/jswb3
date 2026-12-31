# Active workflow has no scheduled runs

Repository [s65839992-svg/jswb3](https://github.com/s65839992-svg/jswb3) is public and is not a fork. All times below are UTC on 2026-12-30.

[Workflow 474424219](https://github.com/s65839992-svg/jswb3/actions/workflows/production-public-watch.yml) is active on the default branch main at [ec43cb6](https://github.com/s65839992-svg/jswb3/commit/ec43cb632f1b76cd59ddfecf0e58289f0696292a). The schedule is `7,17,27,37,47,57 * * * *`. A separate push-triggered [build](https://github.com/s65839992-svg/jswb3/actions/runs/52769095182) ran successfully on this commit.

The owner disabled and re-enabled the workflow at 14:30:55. We expected runs at 14:37 and 14:47. At 14:38:07 and 14:48:37 the workflow runs API returned an empty list. At 14:48:47 the repository runs API with event=schedule reported total_count 0. Previous attempts included changing the minute offsets and renaming the workflow. We have no run IDs for the missing events.

Could you check the scheduler registration, actor eligibility and event delivery for this workflow, including whether the two scheduled events were delayed or dropped?
