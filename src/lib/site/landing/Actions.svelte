<script lang="ts">
	import { HOME, LOGIN } from '#lib/client/paths.ts';
	import { site as t } from '#lib/i18n/site.ts';
</script>

<a class="landing-go" href={HOME}>{t.tryIt}</a>
<a class="landing-go landing-go-quiet" href={LOGIN}>{t.signUp}</a>
