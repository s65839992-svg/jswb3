// Only a staging build can arm a fresh BSC test order on the staging origin.
export const stagingBuild=import.meta.env?.MODE==="staging";
export const stagingHost=url=>stagingBuild && url.origin==="https://jswb3-staging.bitmorgan.workers.dev";
export const sampleTitle="B16-MANUAL";
export const candidates=url=>stagingHost(url)?"staging_correctable":"correctable";
