import { Image, Pressable, StyleSheet, View } from 'react-native';
import { ExternalLink, Newspaper } from '../../components/icons';
import { Button, Callout, Loading, Screen, T } from '../../components/ui';
import { coverUri, isRecent, useLatestPosts } from '../../lib/blog';
import { shortDate } from '../../lib/format';
import { openWebsite } from '../../lib/website';
import { RADIUS, SPACE, useTheme } from '../../theme';

/** One post: picture, category and date, title, summary. Opens the post on the website. */
export function PostCard({ post, compact = false }) {
  const { colors } = useTheme();
  const uri = coverUri(post);
  return (
    <Pressable
      onPress={() => openWebsite(`/blog/${post.slug}`)}
      accessibilityRole="link"
      accessibilityLabel={`${post.title}. Opens on the website`}
      testID={`post-${post.slug}`}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: colors.surface1,
          borderColor: colors.border,
          opacity: pressed ? 0.85 : 1,
        },
      ]}
    >
      {uri ? (
        <Image
          source={{ uri }}
          accessibilityIgnoresInvertColors
          style={[styles.cover, compact && styles.coverCompact]}
          resizeMode="cover"
        />
      ) : (
        <View
          style={[
            styles.cover,
            compact && styles.coverCompact,
            styles.noCover,
            { backgroundColor: colors.surface2 },
          ]}
        >
          <Newspaper size={36} color={colors.primary} />
        </View>
      )}
      <View style={{ padding: SPACE(4) }}>
        <View style={styles.meta}>
          {isRecent(post) && (
            <View style={[styles.pill, { backgroundColor: colors.primary }]}>
              <T variant="small" color="#000000" style={{ fontWeight: '700' }}>
                New
              </T>
            </View>
          )}
          <T variant="small" color={colors.muted}>
            {[post.category, shortDate(post.publishedAt)].filter(Boolean).join(' · ')}
          </T>
        </View>
        <T style={{ fontWeight: '700', fontSize: 17, marginTop: SPACE(1.5) }}>{post.title}</T>
        <T variant="small" numberOfLines={compact ? 2 : 3} style={{ marginTop: SPACE(1) }}>
          {post.excerpt}
        </T>
      </View>
    </Pressable>
  );
}

/** What's new: the latest blog posts. Each opens on the website, where the full blog is. */
export default function WhatsNew() {
  const q = useLatestPosts(10);
  if (q.isPending) return <Loading />;
  const items = q.data?.items || [];
  return (
    <Screen edges={['left', 'right']} refreshing={q.isRefetching} onRefresh={q.refetch}>
      <T variant="title" accessibilityRole="header">
        What’s new
      </T>
      <T variant="muted" style={{ marginTop: SPACE(1), marginBottom: SPACE(5) }}>
        News, tips and updates from The Nine Energy. Tap a post to read it on our website.
      </T>
      {q.isError && <Callout tone="danger">{`${q.error.message} Pull down to try again.`}</Callout>}
      {!q.isError && items.length === 0 && (
        <Callout tone="info">No news yet. New posts will appear here.</Callout>
      )}
      {items.map((post) => (
        <PostCard key={post.slug} post={post} />
      ))}
      {items.length > 0 && (
        <Button
          title="See all on the website"
          variant="secondary"
          icon={ExternalLink}
          testID="blog-all"
          onPress={() => openWebsite('/blog')}
          style={{ marginTop: SPACE(2) }}
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    borderRadius: RADIUS.card,
    overflow: 'hidden',
    marginBottom: SPACE(4),
  },
  cover: { width: '100%', aspectRatio: 16 / 9 },
  coverCompact: { aspectRatio: 2.4 },
  noCover: { alignItems: 'center', justifyContent: 'center' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: SPACE(2), flexWrap: 'wrap' },
  pill: { borderRadius: RADIUS.pill, paddingHorizontal: SPACE(2), paddingVertical: 2 },
});
